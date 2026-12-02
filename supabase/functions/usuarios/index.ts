// Função "usuarios" (Supabase Edge Function)
// Login por nome.sobrenome com limite de tentativas, troca da senha temporária
// e administração de usuários (criar, resetar senha, mudar perfil, ativar/desativar).
// Publicar com verify_jwt = false: a função confere o login de quem chama.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const MAX_TENTATIVAS = 5;
const DOMINIO_EMAIL = 'usuarios.cipa-azul.local'; // e-mail interno, ninguém recebe mensagens nele
const BANIDO = '876000h'; // cerca de 100 anos: impede o login direto pela API do Supabase

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function chave(novas: string, antiga: string): string {
  try {
    const v = Deno.env.get(novas);
    if (v) { const k = JSON.parse(v); if (k.default) return k.default; }
  } catch { /* usa a chave antiga */ }
  return Deno.env.get(antiga) ?? '';
}

const URL_SB = Deno.env.get('SUPABASE_URL') ?? '';
const CHAVE_SECRETA = chave('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
const CHAVE_PUBLICA = chave('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
const opcoes = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_SB, CHAVE_SECRETA, opcoes);

class Recusa extends Error {
  constructor(msg: string, public status = 400) { super(msg); }
}

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function texto(v: unknown, max = 60): string {
  if (typeof v !== 'string') return '';
  return v.trim().replace(/\s+/g, ' ').slice(0, max);
}

function semAcento(v: string): string {
  return v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '');
}

function senhaTemporaria(): string {
  const maius = 'ABCDEFGHJKLMNPQRSTUVWXYZ', minus = 'abcdefghijkmnpqrstuvwxyz', num = '23456789';
  const todos = maius + minus + num;
  const n = new Uint32Array(10);
  crypto.getRandomValues(n);
  const c = Array.from(n, (x) => todos[x % todos.length]);
  c[0] = maius[n[0] % maius.length];
  c[4] = minus[n[4] % minus.length];
  c[7] = num[n[7] % num.length];
  return c.join('');
}

function senhaValida(s: string): string | null {
  if (s.length < 8) return 'A nova senha precisa ter pelo menos 8 caracteres.';
  if (s.length > 72) return 'A nova senha pode ter no máximo 72 caracteres.';
  if (!/[A-Za-z]/.test(s) || !/[0-9]/.test(s)) return 'A nova senha precisa ter letras e números.';
  return null;
}

async function historico(usuario: string | null, operacao: string, depois: Record<string, unknown>) {
  await admin.from('historico').insert({ tabela: 'usuarios', operacao, usuario, depois });
}

async function quemChama(req: Request) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) throw new Recusa('Entre novamente.', 401);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new Recusa('Sessão expirada. Entre novamente.', 401);
  const { data: p } = await admin.from('perfis').select('*').eq('user_id', data.user.id).maybeSingle();
  if (!p || !p.ativo || p.bloqueado_em) throw new Recusa('Acesso não permitido.', 403);
  return p;
}

async function exigeAdmin(req: Request) {
  const p = await quemChama(req);
  if (p.perfil !== 'administrador' || p.troca_senha) throw new Recusa('Somente administradores podem fazer isso.', 403);
  return p;
}

// ---------- ações ----------

async function entrar(corpo: Record<string, unknown>) {
  const usuario = texto(corpo.usuario, 80).toLowerCase();
  const senha = typeof corpo.senha === 'string' ? corpo.senha : '';
  const generico = 'Usuário ou senha incorretos.';
  if (!usuario || !senha) throw new Recusa('Informe usuário e senha.');

  const { data: p } = await admin.from('perfis').select('*').eq('usuario', usuario).maybeSingle();
  if (!p) throw new Recusa(generico, 401);
  if (p.bloqueado_em) throw new Recusa(`Usuário bloqueado após ${MAX_TENTATIVAS} tentativas incorretas. Peça ao administrador para resetar a senha.`, 423);
  if (!p.ativo) throw new Recusa('Usuário desativado. Procure o administrador.', 403);

  const cliente = createClient(URL_SB, CHAVE_PUBLICA, opcoes);
  const { data, error } = await cliente.auth.signInWithPassword({ email: p.email, password: senha });
  if (error || !data.session) {
    const tentativas = p.tentativas + 1;
    if (tentativas >= MAX_TENTATIVAS) {
      await admin.from('perfis').update({ tentativas, bloqueado_em: new Date().toISOString() }).eq('user_id', p.user_id);
      await admin.auth.admin.updateUserById(p.user_id, { ban_duration: BANIDO });
      await historico(p.user_id, 'BLOQUEIO', { usuario: p.usuario, tentativas });
      throw new Recusa(`Usuário bloqueado após ${MAX_TENTATIVAS} tentativas incorretas. Peça ao administrador para resetar a senha.`, 423);
    }
    await admin.from('perfis').update({ tentativas }).eq('user_id', p.user_id);
    const resta = MAX_TENTATIVAS - tentativas;
    throw new Recusa(`${generico} ${resta === 1 ? 'Resta 1 tentativa' : `Restam ${resta} tentativas`} antes do bloqueio.`, 401);
  }

  await admin.from('perfis').update({ tentativas: 0, ultimo_acesso: new Date().toISOString() }).eq('user_id', p.user_id);
  return {
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
    troca_senha: p.troca_senha,
  };
}

async function trocarSenha(req: Request, corpo: Record<string, unknown>) {
  const p = await quemChama(req);
  const nova = typeof corpo.nova === 'string' ? corpo.nova : '';
  const erro = senhaValida(nova);
  if (erro) throw new Recusa(erro);
  const { error } = await admin.auth.admin.updateUserById(p.user_id, { password: nova });
  if (error) throw new Recusa('Não foi possível trocar a senha: ' + error.message);
  await admin.from('perfis').update({ troca_senha: false }).eq('user_id', p.user_id);
  await historico(p.user_id, 'TROCA_SENHA', { usuario: p.usuario });
  return { ok: true };
}

async function nomeDeUsuario(nome: string, sobrenome: string): Promise<string> {
  const primeiro = semAcento(nome).split(' ').filter(Boolean)[0] ?? '';
  const ultimo = semAcento(sobrenome).split(' ').filter(Boolean).pop() ?? '';
  if (!primeiro || !ultimo) throw new Recusa('Nome e sobrenome precisam ter letras.');
  const base = `${primeiro}.${ultimo}`;
  const { data } = await admin.from('perfis').select('usuario').like('usuario', `${base}%`);
  const usados = new Set((data ?? []).map((r) => r.usuario));
  if (!usados.has(base)) return base;
  for (let i = 2; i < 100; i++) if (!usados.has(base + i)) return base + i;
  throw new Recusa('Não foi possível gerar um nome de usuário livre.');
}

async function criar(req: Request, corpo: Record<string, unknown>) {
  const quem = await exigeAdmin(req);
  const nome = texto(corpo.nome), sobrenome = texto(corpo.sobrenome);
  const perfil = corpo.perfil === 'administrador' ? 'administrador' : 'usuario';
  if (!nome || !sobrenome) throw new Recusa('Informe nome e sobrenome.');
  const usuario = await nomeDeUsuario(nome, sobrenome);
  const email = `${usuario}@${DOMINIO_EMAIL}`;
  const senha = senhaTemporaria();

  const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error || !data.user) throw new Recusa('Não foi possível criar o usuário: ' + (error?.message ?? ''));
  const { error: e2 } = await admin.from('perfis').insert({
    user_id: data.user.id, usuario, email, nome, sobrenome, perfil, troca_senha: true,
  });
  if (e2) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw new Recusa('Não foi possível criar o usuário: ' + e2.message);
  }
  await historico(quem.user_id, 'CRIAR', { usuario, perfil });
  return { usuario, senha_temporaria: senha };
}

async function alvo(corpo: Record<string, unknown>) {
  const id = typeof corpo.user_id === 'string' ? corpo.user_id : '';
  const { data: p } = await admin.from('perfis').select('*').eq('user_id', id).maybeSingle();
  if (!p) throw new Recusa('Usuário não encontrado.', 404);
  return p;
}

async function resetar(req: Request, corpo: Record<string, unknown>) {
  const quem = await exigeAdmin(req);
  const p = await alvo(corpo);
  const senha = senhaTemporaria();
  const { error } = await admin.auth.admin.updateUserById(p.user_id, {
    password: senha, ban_duration: p.ativo ? 'none' : BANIDO,
  });
  if (error) throw new Recusa('Não foi possível resetar a senha: ' + error.message);
  await admin.from('perfis').update({ tentativas: 0, bloqueado_em: null, troca_senha: true }).eq('user_id', p.user_id);
  await historico(quem.user_id, 'RESETAR_SENHA', { usuario: p.usuario });
  return { usuario: p.usuario, senha_temporaria: senha };
}

async function alterar(req: Request, corpo: Record<string, unknown>) {
  const quem = await exigeAdmin(req);
  const p = await alvo(corpo);
  const mudanca: Record<string, unknown> = {};
  if (corpo.perfil === 'administrador' || corpo.perfil === 'usuario') mudanca.perfil = corpo.perfil;
  if (typeof corpo.ativo === 'boolean') mudanca.ativo = corpo.ativo;
  if (p.user_id === quem.user_id && (mudanca.perfil === 'usuario' || mudanca.ativo === false)) {
    throw new Recusa('Você não pode tirar o próprio acesso de administrador nem se desativar.');
  }
  if (!Object.keys(mudanca).length) throw new Recusa('Nada para alterar.');
  if ('ativo' in mudanca) {
    const banir = mudanca.ativo === false || !!p.bloqueado_em;
    const { error } = await admin.auth.admin.updateUserById(p.user_id, { ban_duration: banir ? BANIDO : 'none' });
    if (error) throw new Recusa('Não foi possível alterar o usuário: ' + error.message);
  }
  const { error } = await admin.from('perfis').update(mudanca).eq('user_id', p.user_id);
  if (error) throw new Recusa('Não foi possível alterar o usuário: ' + error.message);
  await historico(quem.user_id, 'ALTERAR', { usuario: p.usuario, ...mudanca });
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resposta({ erro: 'Use POST.' }, 405);
  try {
    const corpo = await req.json().catch(() => ({})) as Record<string, unknown>;
    switch (corpo.acao) {
      case 'entrar': return resposta(await entrar(corpo));
      case 'trocar_senha': return resposta(await trocarSenha(req, corpo));
      case 'criar': return resposta(await criar(req, corpo));
      case 'resetar': return resposta(await resetar(req, corpo));
      case 'alterar': return resposta(await alterar(req, corpo));
      default: return resposta({ erro: 'Ação desconhecida.' }, 400);
    }
  } catch (e) {
    if (e instanceof Recusa) return resposta({ erro: e.message }, e.status);
    console.error(e);
    return resposta({ erro: 'Erro interno. Tente de novo em instantes.' }, 500);
  }
});
