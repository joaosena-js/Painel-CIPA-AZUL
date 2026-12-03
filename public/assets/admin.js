// Tela de cadastro do Painel CIPA Azul (versão 3).
// Lê e grava no Supabase. As regras de negócio e as permissões estão no banco (schema.sql)
// e na função "usuarios"; as validações daqui orientam quem preenche, não protegem.
(() => {
  'use strict';

  const cfg = window.CIPA_CONFIG || {};
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];
  const TIPOS_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
  const LIMITE_FOTO = 5 * 1024 * 1024;
  const MAX_FOTOS = 10;
  const LADO_MAX = 1600; // fotos maiores são reduzidas para no máximo 1600 px no lado maior

  // Funcionalidades que podem ser marcadas em um perfil de acesso (mesma lista do banco)
  const FUNCIONALIDADES = [
    ['bases', 'Bases', 'Cadastrar, editar e desativar bases'],
    ['cipas', 'CIPA', 'Cadastrar a composição da CIPA de cada base'],
    ['temas', 'Temas semanais', 'Cadastrar os temas dos diálogos'],
    ['acoes', 'Ações', 'Registrar ações com fotos e alterar as próprias'],
    ['acoes_todas', 'Ações de todos', 'Alterar e excluir ações registradas por qualquer pessoa'],
    ['forum', 'Fórum Nacional', 'Cadastrar reuniões e marcar as bases presentes'],
    ['usuarios', 'Usuários', 'Criar usuários, resetar senha, ativar e desativar'],
    ['historico', 'Histórico', 'Consultar o histórico de alterações']
  ];
  const estado = { perfil: null, bases: [], temas: [], acoes: [], forum: [], usuarios: [], perfis: [] };
  const fotosAcao = { atuais: [], removidas: new Set(), novas: [] };
  let sb = null;

  // ---------- utilidades ----------
  const el = (tag, attrs = {}, ...filhos) => {
    const e = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    filhos.flat().forEach((f) => e.append(f instanceof Node ? f : document.createTextNode(f ?? '')));
    return e;
  };
  const dataBR = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
  const dataHoraBR = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '');
  const toast = (msg) => {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600);
  };
  const aviso = (msg) => { const a = $('#aviso'); a.textContent = msg || ''; a.hidden = !msg; };
  const ehAdmin = () => !!estado.perfil?.acesso?.administrador;
  // O Administrador tem todas as funcionalidades; "administrador" sozinho indica algo exclusivo dele
  const pode = (f) => ehAdmin() || (f !== 'administrador' && (estado.perfil?.acesso?.permissoes || []).includes(f));
  const podeAlgum = (lista) => lista.split(' ').some(pode);
  const tabelaDe = (aba) => (aba === 'perfis' ? 'perfis_acesso' : aba);

  // Traduz erros do banco para mensagens que o usuário entende
  const MSG_RESTRICAO = {
    cipas_composta_ou_designada: 'CIPA Composta precisa de Eleitos e Indicados (total maior que zero) e nenhum Designado. CIPA com Designado precisa de pelo menos 1 Designado.',
    cipas_base_id_key: 'Esta base já tem CIPA cadastrada. Edite a CIPA existente.',
    bases_apelido_check: 'Sigla deve ter de 2 a 10 letras maiúsculas ou números, sem espaços.',
    bases_apelido_key: 'Já existe uma base com esta sigla.',
    temas_semana_key: 'Já existe um tema cadastrado para esta semana.',
    temas_uma_semana_atual: 'Só pode haver um tema com situação "Semana atual". Mude o anterior para "Realizado" primeiro.',
    forum_presenca_so_realizada: 'Bases presentes só podem ser marcadas em reunião Realizada.',
    acoes_descricao_check: 'A descrição pode ter no máximo 300 caracteres.',
    perfis_acesso_nome_key: 'Já existe um perfil com este nome.',
    perfis_acesso_nome_check: 'O nome do perfil precisa ter de 2 a 40 caracteres.',
    perfis_perfil_id_fkey: 'Este perfil está em uso. Mude o perfil dos usuários que o usam antes de excluir.'
  };
  const traduzErro = (e) => {
    if (!e) return 'Erro desconhecido.';
    const txt = `${e.message || ''} ${e.details || ''}`;
    const chave = Object.keys(MSG_RESTRICAO).find((k) => txt.includes(k));
    if (chave) return MSG_RESTRICAO[chave];
    if (e.code === '23503') return 'Este registro está ligado a outros cadastros (CIPA, ações ou fórum). Remova os vínculos antes ou desative a base.';
    if (e.code === '23505') return 'Registro repetido: já existe um cadastro com estes dados.';
    if (e.code === '23514') return 'Algum valor não atende às regras do cadastro. Confira os campos.';
    if (e.code === '42501' || /row-level security|violates row-level/i.test(txt)) return 'Seu usuário não tem permissão para esta alteração.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(txt)) return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
    return e.message || String(e);
  };

  const valores = (form) => Object.fromEntries(new FormData(form).entries());
  const inteiro = (v) => (v === '' || v === undefined || v === null ? null : Number.parseInt(v, 10));
  // Atenção: em JavaScript null >= 0 é true, por isso a checagem usa Number.isInteger
  const naoNegativo = (n) => Number.isInteger(n) && n >= 0;
  const erroForm = (form, msg) => { $('[data-erro]', form).textContent = msg || ''; };

  // ---------- função "usuarios" (login, senha e administração de usuários) ----------
  async function chamarFuncao(corpo) {
    const headers = { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey };
    const { data } = await sb.auth.getSession();
    if (data.session) headers.Authorization = 'Bearer ' + data.session.access_token;
    let resp;
    try {
      resp = await fetch(`${cfg.supabaseUrl}/functions/v1/usuarios`, { method: 'POST', headers, body: JSON.stringify(corpo) });
    } catch {
      throw new Error('Sem conexão com o servidor. Verifique a internet e tente de novo.');
    }
    const json = await resp.json().catch(() => ({}));
    if (resp.status === 404 && !json.erro) throw new Error('A função "usuarios" não foi publicada no Supabase. Veja o README.');
    if (!resp.ok) throw new Error(json.erro || json.message || json.msg || `Erro ${resp.status}.`);
    return json;
  }

  // ---------- inicialização ----------
  async function iniciar() {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) {
      $('#tela-config').hidden = false;
      pronto();
      return;
    }
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    $('[data-ufs]').append(el('option', { value: '', text: 'Selecione' }), ...UFS.map((u) => el('option', { value: u, text: u })));
    ligarEventos();
    $('[data-op-permissoes]').append(...FUNCIONALIDADES.map(([v, nome, desc]) => el('label', {},
      el('input', { type: 'checkbox', name: 'permissoes', value: v }),
      el('span', {}, el('b', { text: nome }), el('small', { text: desc })))));
    const { data } = await sb.auth.getSession();
    await aoMudarSessao(data.session);
    pronto();
    // setTimeout evita chamar o banco dentro do próprio aviso de login (recomendação do Supabase)
    sb.auth.onAuthStateChange((_ev, sessao) => { setTimeout(() => aoMudarSessao(sessao), 0); });
  }

  // Tira a tela de carregamento quando a primeira tela estiver pronta
  function pronto() {
    const c = $('#carregando');
    if (!c || c.classList.contains('saindo')) return;
    c.classList.add('saindo');
    setTimeout(() => c.remove(), 400);
  }

  let sessaoAtual = null;
  function mostrar(tela) {
    ['login', 'troca', 'app'].forEach((t) => { $('#tela-' + t).hidden = t !== tela; });
  }

  async function aoMudarSessao(sessao, forcar = false) {
    if (!forcar && (sessao?.user?.id || null) === (sessaoAtual?.user?.id || null) && sessaoAtual !== null) return;
    sessaoAtual = sessao;
    const logado = !!sessao;
    ['#sair', '#usuario', '#trocar'].forEach((s) => { $(s).hidden = !logado; });
    aviso('');
    if (!logado) { estado.perfil = null; mostrar('login'); return; }
    mostrar(null);

    const { data, error } = await sb.from('perfis').select('*, acesso:perfis_acesso(*)').eq('user_id', sessao.user.id).maybeSingle();
    if (error) {
      aviso(`Não foi possível carregar o seu perfil (${error.code || ''} ${error.message}). Confira se o schema.sql foi executado por completo.`);
      return;
    }
    if (!data) { aviso('Seu login não tem perfil cadastrado. Peça ao administrador para criar o seu usuário.'); return; }
    if (!data.ativo || data.bloqueado_em) { aviso('Seu usuário está bloqueado ou desativado. Procure o administrador.'); await sb.auth.signOut(); return; }
    estado.perfil = data;
    $('#usuario').textContent = `${data.nome} ${data.sobrenome}`;
    $('#perfil-usuario').textContent = `${data.acesso?.nome || 'Sem perfil'} | ${data.usuario}`;
    $('#avatar').textContent = (data.nome[0] + data.sobrenome[0]).toUpperCase();
    if (data.troca_senha) { abrirTroca(true); return; }

    $$('#menu [data-permissao]').forEach((b) => { b.hidden = !podeAlgum(b.dataset.permissao); });
    $$('#menu .menu-grupo').forEach((g) => {
      let n = g.nextElementSibling, algum = false;
      while (n && !n.classList.contains('menu-grupo')) { if (!n.hidden) algum = true; n = n.nextElementSibling; }
      g.hidden = !algum;
    });
    mostrar('app');
    await carregarTudo();
    const ativa = $('#menu .on:not([hidden])') || $('#menu [data-aba]:not([hidden])');
    if (!ativa) {
      $$('[data-painel]').forEach((p) => { p.hidden = true; });
      $('#titulo-pagina').textContent = 'Sem funcionalidades liberadas';
      aviso('Seu perfil de acesso não tem nenhuma funcionalidade liberada. Procure o administrador.');
      return;
    }
    trocarAba(ativa.dataset.aba);
  }

  function abrirTroca(obrigatoria) {
    const f = $('#form-troca');
    f.reset(); erroForm(f, '');
    f.elements.usuario.value = estado.perfil?.usuario || '';
    $('[data-mostrar-senha]', f).checked = false;
    ['nova', 'repete'].forEach((n) => { f.elements[n].type = 'password'; });
    conferirRequisitos();
    $('[data-troca-texto]').textContent = obrigatoria
      ? 'Você entrou com uma senha temporária. Crie a sua senha para continuar.'
      : 'Crie uma nova senha para o seu usuário.';
    $('[data-voltar]', f).hidden = obrigatoria;
    $('#trocar').hidden = true;
    mostrar('troca');
    f.elements.nova.focus();
  }

  async function carregarTudo() {
    try {
      const consultas = [
        sb.from('cadastro_bases').select('*').order('apelido'),
        sb.from('temas').select('*').order('semana', { ascending: false }),
        sb.from('acoes').select('*, acao_fotos(id, arquivo)').order('data', { ascending: false }).order('id', { ascending: false }).limit(500),
        sb.from('perfis_acesso').select('*').order('administrador', { ascending: false }).order('nome'),
        pode('forum') ? sb.from('forum').select('*, forum_bases(base_id)').order('data', { ascending: false }).order('horario', { ascending: false }) : null,
        pode('usuarios') ? sb.from('perfis').select('*').order('usuario') : null
      ];
      const res = await Promise.all(consultas.map((c) => c || Promise.resolve({ data: null })));
      for (const r of res) if (r.error) throw r.error;
      const [b, t, a, pa, f, u] = res;
      Object.assign(estado, { bases: b.data, temas: t.data, acoes: a.data, perfis: pa.data, forum: f.data || [], usuarios: u.data || [estado.perfil] });
      preencherOpcoes();
      ['bases', 'cipas', 'temas', 'acoes', 'forum', 'usuarios', 'perfis'].forEach(desenhar);
    } catch (e) {
      aviso('Não foi possível carregar os dados: ' + traduzErro(e));
    }
  }

  function preencherOpcoes() {
    const rotulo = (b) => `${b.apelido} (${b.cidade}/${b.uf})${b.ativa ? '' : ', inativa'}`;
    $$('[data-op-bases]').forEach((s) => {
      const atual = s.value;
      const todas = s.hasAttribute('data-com-todas');
      const lista = todas ? estado.bases : estado.bases.filter((b) => b.ativa || String(b.id) === atual);
      s.replaceChildren(el('option', { value: '', text: todas ? 'Todas' : 'Selecione' }),
        ...lista.map((b) => el('option', { value: b.id, text: rotulo(b) })));
      s.value = atual;
    });
    $$('[data-op-temas]').forEach((s) => {
      const atual = s.value;
      s.replaceChildren(el('option', { value: '', text: 'Selecione' }),
        ...estado.temas.map((t) => el('option', { value: t.semana, text: `Semana de ${dataBR(t.semana)}: ${t.tema}` })));
      s.value = atual;
    });
    opcoesCipaBases();
    const sp = $('[data-op-perfis]');
    const atualPerfil = sp.value;
    sp.replaceChildren(el('option', { value: '', text: 'Selecione' }),
      ...estado.perfis.filter((x) => ehAdmin() || !x.administrador).map((x) => el('option', { value: x.id, text: x.nome })));
    sp.value = atualPerfil;
    const pres = $('[data-op-presenca]');
    const marcadas = new Set($$('input:checked', pres).map((i) => i.value));
    pres.replaceChildren(...estado.bases.filter((b) => b.ativa).map((b) => el('label', {},
      el('input', { type: 'checkbox', name: 'presenca', value: b.id, checked: marcadas.has(String(b.id)) }),
      el('span', {}, b.apelido, ' ', el('small', { text: `${b.cidade}/${b.uf}` })))));
    contarPresenca();
  }

  // Na CIPA nova, só aparecem bases que ainda não têm CIPA
  function opcoesCipaBases(baseFixa) {
    const s = $('[data-op-cipa-bases]');
    const lista = baseFixa ? estado.bases.filter((b) => b.id === baseFixa) : estado.bases.filter((b) => !b.cipa_id);
    s.replaceChildren(el('option', { value: '', text: lista.length ? 'Selecione' : 'Todas as bases já têm CIPA' }),
      ...lista.map((b) => el('option', { value: b.id, text: `${b.apelido} (${b.cidade}/${b.uf})` })));
    s.disabled = !!baseFixa;
    if (baseFixa) s.value = baseFixa;
  }

  const base = (id) => estado.bases.find((b) => b.id === id);
  const nomeBase = (id) => base(id)?.apelido || '?';
  const nomeTema = (semana) => estado.temas.find((t) => t.semana === semana)?.tema || '';
  const nomeUsuario = (id) => estado.usuarios.find((u) => u.user_id === id)?.usuario || '';
  const urlFoto = (arquivo) => `${cfg.supabaseUrl}/storage/v1/object/public/fotos/${arquivo.split('/').map(encodeURIComponent).join('/')}`;
  const podeEditarAcao = (a) => pode('acoes_todas') || (pode('acoes') && a.criado_por === estado.perfil?.user_id);
  const nomePerfil = (id) => estado.perfis.find((x) => x.id === id)?.nome || '?';
  const horaBR = (h) => (h ? h.slice(0, 5) : '');

  // ---------- listas ----------
  function tabela(tbl, cabecalho, linhas, vazio) {
    tbl.replaceChildren();
    if (!linhas.length) { tbl.append(el('caption', { class: 'vazio', text: vazio })); return; }
    tbl.append(el('thead', {}, el('tr', {}, cabecalho.map(([t, cls]) => el('th', { class: cls || '', text: t })))));
    tbl.append(el('tbody', {}, linhas));
    // Em telas estreitas cada linha vira um cartão; o rótulo vem do cabeçalho
    linhas.forEach((tr) => [...tr.children].forEach((td, i) => { if (cabecalho[i]?.[0]) td.dataset.rotulo = cabecalho[i][0]; }));
  }
  const botoesLinha = (aba, reg, podeExcluir = true) => el('td', { class: 'acoes-linha' },
    el('button', { type: 'button', class: 'btn btn-claro btn-mini', text: 'Editar', onclick: () => editar(aba, reg) }),
    podeExcluir ? el('button', { type: 'button', class: 'btn btn-perigo btn-mini', text: 'Excluir', onclick: () => excluir(aba, reg) }) : '');
  const TIPO = { composta: 'Composta', designada: 'Designado' };

  function situacaoUsuario(u) {
    if (!u.ativo) return ['Desativado', 'cinza'];
    if (u.bloqueado_em) return ['Bloqueado', 'alerta'];
    if (u.troca_senha) return ['Aguardando primeiro acesso', 'atencao'];
    return ['Ativo', 'ok'];
  }

  function desenhar(aba) {
    const tbl = $(`[data-lista="${aba}"]`);
    if (aba === 'bases') {
      tabela(tbl, [['Base'], ['Cidade'], ['UF'], ['CIPA'], ['Situação'], ['']],
        estado.bases.map((b) => el('tr', {},
          el('td', {}, el('b', { text: b.apelido })), el('td', { text: b.cidade }), el('td', { text: b.uf }),
          el('td', {}, el('span', { class: 'selo' + (b.tipo ? '' : ' atencao'), text: b.tipo ? TIPO[b.tipo] : 'Sem CIPA (fora do painel)' })),
          el('td', {}, el('span', { class: 'selo' + (b.ativa ? '' : ' cinza'), text: b.ativa ? 'Ativa' : 'Inativa' })),
          botoesLinha('bases', b))), 'Nenhuma base cadastrada.');
    }
    if (aba === 'cipas') {
      const comCipa = estado.bases.filter((b) => b.cipa_id);
      tabela(tbl, [['Base'], ['Tipo'], ['Eleitos', 'n'], ['Indicados', 'n'], ['Designados', 'n'], ['Total', 'n'], ['']],
        comCipa.map((b) => el('tr', {},
          el('td', {}, el('b', { text: b.apelido }), ' ', el('small', { text: `${b.cidade}/${b.uf}` })),
          el('td', {}, el('span', { class: 'selo', text: TIPO[b.tipo] })),
          el('td', { class: 'n', text: b.eleitos }), el('td', { class: 'n', text: b.indicados }), el('td', { class: 'n', text: b.designados }),
          el('td', { class: 'n' }, el('b', { text: b.eleitos + b.indicados + b.designados })),
          botoesLinha('cipas', b))), 'Nenhuma CIPA cadastrada. Cadastre a base primeiro e depois a CIPA dela.');
    }
    if (aba === 'temas') {
      tabela(tbl, [['Semana'], ['Tema'], ['Situação'], ['']],
        estado.temas.map((t) => el('tr', {}, el('td', { text: dataBR(t.semana) }), el('td', { text: t.tema }),
          el('td', {}, el('span', { class: 'selo', text: t.situacao })), botoesLinha('temas', t))), 'Nenhum tema cadastrado.');
    }
    if (aba === 'acoes') {
      const filtro = $('[data-filtro-acoes]').value;
      const lista = estado.acoes.filter((a) => !filtro || String(a.base_id) === filtro);
      tabela(tbl, [['Data'], ['Base'], ['Tema da semana'], ['Descrição'], ['Fotos'], ['Registrado por'], ['']],
        lista.map((a) => el('tr', {},
          el('td', { text: dataBR(a.data) }), el('td', {}, el('b', { text: nomeBase(a.base_id) })),
          el('td', { text: nomeTema(a.semana) }), el('td', { text: a.descricao || '' }),
          el('td', {}, a.acao_fotos.length
            ? el('div', { class: 'miniaturas' }, a.acao_fotos.slice(0, 3).map((f) => el('img', { src: urlFoto(f.arquivo), alt: 'Foto da ação', loading: 'lazy' })),
              a.acao_fotos.length > 3 ? el('small', { text: `+${a.acao_fotos.length - 3}` }) : '')
            : el('span', { class: 'selo cinza', text: 'Sem fotos' })),
          el('td', { text: a.criado_por === estado.perfil.user_id ? 'Você' : nomeUsuario(a.criado_por) }),
          podeEditarAcao(a) ? botoesLinha('acoes', a) : el('td'))), 'Nenhuma ação registrada.');
    }
    if (aba === 'forum') {
      tabela(tbl, [['Data'], ['Horário'], ['Pauta'], ['Formato'], ['Situação'], ['Bases presentes'], ['']],
        estado.forum.map((f) => el('tr', {}, el('td', { text: dataBR(f.data) }), el('td', { text: horaBR(f.horario) || 'A definir' }),
          el('td', { text: f.pauta }), el('td', { text: f.formato }),
          el('td', {}, el('span', { class: 'selo', text: f.situacao })),
          el('td', {}, f.situacao === 'Realizada'
            ? el('span', { title: f.forum_bases.map((x) => nomeBase(x.base_id)).sort().join(', '), text: `${f.forum_bases.length} de ${estado.bases.filter((b) => b.ativa).length}` })
            : ''),
          botoesLinha('forum', f))), 'Nenhuma reunião cadastrada.');
    }
    if (aba === 'usuarios') {
      const adminIds = new Set(estado.perfis.filter((x) => x.administrador).map((x) => x.id));
      tabela(tbl, [['Usuário'], ['Nome'], ['Perfil de acesso'], ['Situação'], ['Último acesso'], ['']],
        estado.usuarios.map((u) => {
          const [sit, cls] = situacaoUsuario(u);
          const eu = u.user_id === estado.perfil.user_id;
          // Contas de Administrador só são alteradas por um Administrador
          const bloqueada = eu || (adminIds.has(u.perfil_id) && !ehAdmin());
          const seletor = el('select', { class: 'select-mini', 'aria-label': `Perfil de ${u.usuario}`, disabled: bloqueada },
            estado.perfis.filter((x) => ehAdmin() || !x.administrador || x.id === u.perfil_id)
              .map((x) => el('option', { value: x.id, text: x.nome })));
          seletor.value = u.perfil_id;
          seletor.addEventListener('change', async () => {
            const ok = await alterarUsuario(u, { perfil_id: Number(seletor.value) });
            if (!ok) seletor.value = u.perfil_id;
          });
          return el('tr', {},
            el('td', {}, el('b', { text: u.usuario })), el('td', { text: `${u.nome} ${u.sobrenome}` }),
            el('td', {}, seletor),
            el('td', {}, el('span', { class: 'selo ' + cls, text: sit })),
            el('td', { text: dataHoraBR(u.ultimo_acesso) || 'Nunca' }),
            el('td', { class: 'acoes-linha' },
              eu ? el('small', { text: 'Altere a sua senha pelo ícone de cadeado no topo' }) : '',
              bloqueada ? '' : el('button', { type: 'button', class: 'btn btn-claro btn-mini', text: 'Resetar senha', onclick: () => resetarSenha(u) }),
              bloqueada ? '' : el('button', {
                type: 'button', class: 'btn btn-mini ' + (u.ativo ? 'btn-perigo' : 'btn-claro'), text: u.ativo ? 'Desativar' : 'Ativar',
                onclick: () => alterarUsuario(u, { ativo: !u.ativo })
              })));
        }), 'Nenhum usuário.');
    }
    if (aba === 'perfis') {
      const uso = (id) => estado.usuarios.filter((u) => u.perfil_id === id).length;
      const nomesF = Object.fromEntries(FUNCIONALIDADES.map(([v, n]) => [v, n]));
      tabela(tbl, [['Perfil'], ['Funcionalidades'], ['Usuários', 'n'], ['']],
        estado.perfis.map((x) => el('tr', {},
          el('td', {}, el('b', { text: x.nome }), x.descricao ? el('small', { class: 'bloco', text: x.descricao }) : ''),
          el('td', {}, x.administrador
            ? el('span', { class: 'selo', text: 'Todas, inclusive perfis de acesso' })
            : (x.permissoes.length
              ? el('div', { class: 'selos' }, x.permissoes.map((v) => el('span', { class: 'selo', text: nomesF[v] || v })))
              : el('span', { class: 'selo cinza', text: 'Nenhuma' }))),
          el('td', { class: 'n', text: uso(x.id) }),
          x.administrador ? el('td', { class: 'acoes-linha' }, el('small', { text: 'Perfil fixo' }))
            : botoesLinha('perfis', x, uso(x.id) === 0))), 'Nenhum perfil cadastrado.');
    }
  }

  async function desenharHistorico() {
    const tbl = $('[data-lista="historico"]');
    const { data, error } = await sb.from('historico').select('*').order('id', { ascending: false }).limit(100);
    if (error) { aviso('Não foi possível carregar o histórico: ' + traduzErro(error)); return; }
    const OP = {
      INSERT: 'Inclusão', UPDATE: 'Alteração', DELETE: 'Exclusão', CRIAR: 'Criação', RESETAR_SENHA: 'Senha resetada',
      ALTERAR: 'Alteração', BLOQUEIO: 'Bloqueio por senha errada', TROCA_SENHA: 'Troca de senha'
    };
    const CAD = { bases: 'Bases', cipas: 'CIPA', temas: 'Temas', acoes: 'Ações', acao_fotos: 'Fotos', forum: 'Fórum', forum_bases: 'Presença no fórum', usuarios: 'Usuários', perfis_acesso: 'Perfis de acesso' };
    const resumo = (h) => {
      const d = h.depois || h.antes || {};
      return d.usuario || d.apelido || d.tema || d.pauta || d.nome || (d.base_id ? nomeBase(d.base_id) + (d.data ? ` em ${dataBR(d.data)}` : '') : '') || d.arquivo || '';
    };
    tabela(tbl, [['Quando'], ['Cadastro'], ['Operação'], ['Registro'], ['Usuário']],
      data.map((h) => el('tr', {}, el('td', { text: dataHoraBR(h.quando) }), el('td', { text: CAD[h.tabela] || h.tabela }),
        el('td', { text: OP[h.operacao] || h.operacao }), el('td', { text: resumo(h) }),
        el('td', { text: nomeUsuario(h.usuario) || (h.usuario ? h.usuario.slice(0, 8) : '') }))), 'Nenhuma alteração registrada.');
  }

  // ---------- menu ----------
  function menuMovel(abrir) {
    $('#lateral').classList.toggle('aberta', abrir);
    $('#abrir-menu').setAttribute('aria-expanded', abrir ? 'true' : 'false');
  }

  function trocarAba(aba) {
    $$('#menu [data-aba]').forEach((x) => {
      const sel = x.dataset.aba === aba;
      x.classList.toggle('on', sel);
      if (sel) { x.setAttribute('aria-current', 'page'); $('#titulo-pagina').textContent = x.dataset.tituloPagina; $('#descricao-pagina').textContent = x.dataset.descricao; }
      else x.removeAttribute('aria-current');
    });
    document.title = `${$('#titulo-pagina').textContent} | CIPA Azul`;
    menuMovel(false);
    $$('[data-painel]').forEach((p) => { p.hidden = p.dataset.painel !== aba; });
    aviso('');
    if (aba === 'historico') desenharHistorico();
  }

  // ---------- formulários ----------
  const formDe = (aba) => $(`[data-form="${aba}"]`);
  const TITULOS = {
    bases: ['Nova base', 'Editar base'], cipas: ['Nova CIPA', 'Editar CIPA'], temas: ['Novo tema', 'Editar tema'],
    acoes: ['Registrar ação', 'Editar ação'], forum: ['Nova reunião do Fórum', 'Editar reunião'],
    perfis: ['Novo perfil de acesso', 'Editar perfil de acesso']
  };

  function limpar(aba) {
    const f = formDe(aba);
    f.reset();
    erroForm(f, '');
    if (!TITULOS[aba]) return;
    f.elements.id.value = '';
    $('[data-titulo]', f.closest('.cartao')).textContent = TITULOS[aba][0];
    if (aba === 'bases') carregarCidades('', null);
    if (aba === 'cipas') { opcoesCipaBases(); atualizarTipoCipa(); }
    if (aba === 'acoes') { Object.assign(fotosAcao, { atuais: [], removidas: new Set(), novas: [] }); desenharFotosAcao(); }
    if (aba === 'forum') { $$('[data-op-presenca] input').forEach((i) => { i.checked = false; }); atualizarPresenca(); }
  }

  async function editar(aba, reg) {
    const f = formDe(aba);
    limpar(aba);
    f.elements.id.value = aba === 'cipas' ? reg.cipa_id : reg.id;
    $('[data-titulo]', f.closest('.cartao')).textContent = TITULOS[aba][1];
    if (aba === 'bases') {
      f.elements.apelido.value = reg.apelido;
      f.elements.uf.value = reg.uf;
      f.elements.ativa.checked = reg.ativa;
      await carregarCidades(reg.uf, reg.municipio_id);
    } else if (aba === 'cipas') {
      opcoesCipaBases(reg.id);
      f.elements.tipo.value = reg.tipo;
      if (reg.tipo === 'composta') { f.elements.eleitos.value = reg.eleitos; f.elements.indicados.value = reg.indicados; }
      else f.elements.designados.value = reg.designados;
      atualizarTipoCipa();
    } else if (aba === 'temas') {
      ['semana', 'tema', 'situacao'].forEach((k) => { f.elements[k].value = reg[k]; });
    } else if (aba === 'acoes') {
      ['base_id', 'semana', 'data'].forEach((k) => { f.elements[k].value = reg[k]; });
      f.elements.descricao.value = reg.descricao || '';
      fotosAcao.atuais = reg.acao_fotos.slice();
      desenharFotosAcao();
    } else if (aba === 'forum') {
      ['data', 'pauta', 'formato', 'situacao'].forEach((k) => { f.elements[k].value = reg[k]; });
      f.elements.horario.value = horaBR(reg.horario);
      const presentes = new Set(reg.forum_bases.map((x) => String(x.base_id)));
      $$('[data-op-presenca] input').forEach((i) => { i.checked = presentes.has(i.value); });
      atualizarPresenca();
    } else if (aba === 'perfis') {
      f.elements.nome.value = reg.nome;
      f.elements.descricao.value = reg.descricao || '';
      $$('[name=permissoes]', f).forEach((i) => { i.checked = reg.permissoes.includes(i.value); });
    }
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Cidades da UF escolhida (tabela de municípios do IBGE)
  const cacheCidades = new Map();
  async function carregarCidades(uf, selecionar) {
    const s = formDe('bases').elements.municipio_id;
    if (!uf) { s.replaceChildren(el('option', { value: '', text: 'Escolha a UF primeiro' })); s.disabled = true; return; }
    s.disabled = true;
    s.replaceChildren(el('option', { value: '', text: 'Carregando cidades...' }));
    try {
      if (!cacheCidades.has(uf)) {
        const { data, error } = await sb.from('municipios').select('codigo_ibge, nome').eq('uf', uf).order('nome').limit(1000);
        if (error) throw error;
        if (!data.length) throw new Error('A lista de cidades está vazia. Rode o arquivo municipios.sql no Supabase.');
        cacheCidades.set(uf, data);
      }
      s.replaceChildren(el('option', { value: '', text: 'Selecione' }),
        ...cacheCidades.get(uf).map((m) => el('option', { value: m.codigo_ibge, text: m.nome })));
      s.disabled = false;
      if (selecionar) s.value = selecionar;
    } catch (e) {
      s.replaceChildren(el('option', { value: '', text: 'Não foi possível carregar' }));
      erroForm(formDe('bases'), traduzErro(e));
    }
  }

  function atualizarTipoCipa() {
    const f = formDe('cipas');
    const tipo = f.elements.tipo.value;
    $$('[data-tipo-campos]', f).forEach((fs) => { fs.hidden = fs.dataset.tipoCampos !== tipo; });
    f.elements.compostos.value = (inteiro(f.elements.eleitos.value) || 0) + (inteiro(f.elements.indicados.value) || 0);
  }

  function atualizarPresenca() {
    const f = formDe('forum');
    const realizada = f.elements.situacao.value === 'Realizada';
    $('[data-presenca]', f).disabled = !realizada;
    $('[data-presenca-dica]', f).hidden = realizada;
    contarPresenca();
  }
  function contarPresenca() {
    const f = formDe('forum');
    const n = $$('[data-op-presenca] input:checked').length;
    const total = $$('[data-op-presenca] input').length;
    $('[data-presenca-total]', f).textContent = f.elements.situacao.value === 'Realizada' ? `(${n} de ${total})` : '';
  }

  // ---------- fotos da ação ----------
  function desenharFotosAcao() {
    const atuais = $('[data-fotos-atuais]'), novas = $('[data-fotos-novas]');
    atuais.hidden = !fotosAcao.atuais.length;
    atuais.replaceChildren(...fotosAcao.atuais.map((f) => {
      const removida = fotosAcao.removidas.has(f.id);
      return el('div', { class: 'foto-item' + (removida ? ' removida' : '') },
        el('img', { src: urlFoto(f.arquivo), alt: 'Foto já enviada', loading: 'lazy' }),
        el('button', {
          type: 'button', text: removida ? 'Desfazer' : 'Remover',
          onclick: () => { if (removida) fotosAcao.removidas.delete(f.id); else fotosAcao.removidas.add(f.id); desenharFotosAcao(); }
        }),
        el('small', { text: removida ? 'Será removida ao salvar' : 'Enviada' }));
    }));
    novas.replaceChildren(...fotosAcao.novas.map((n, i) => el('div', { class: 'foto-item' },
      el('img', { src: n.url, alt: 'Foto a enviar' }),
      el('button', { type: 'button', text: 'Tirar', onclick: () => { URL.revokeObjectURL(n.url); fotosAcao.novas.splice(i, 1); desenharFotosAcao(); } }),
      el('small', { text: n.arquivo.name }))));
  }

  function adicionarFotos(input) {
    const f = formDe('acoes');
    erroForm(f, '');
    const total = () => fotosAcao.atuais.length - fotosAcao.removidas.size + fotosAcao.novas.length;
    for (const arq of input.files) {
      if (!TIPOS_FOTO.includes(arq.type)) { erroForm(f, `${arq.name}: use JPG, PNG ou WEBP.`); continue; }
      if (total() >= MAX_FOTOS) { erroForm(f, `Limite de ${MAX_FOTOS} fotos por ação.`); break; }
      fotosAcao.novas.push({ arquivo: arq, url: URL.createObjectURL(arq) });
    }
    input.value = '';
    desenharFotosAcao();
  }

  // Reduz fotos grandes (celular) para no máximo 1600 px e JPEG, economizando espaço no Supabase
  async function prepararFoto(arq) {
    try {
      const img = await createImageBitmap(arq);
      const escala = Math.min(1, LADO_MAX / Math.max(img.width, img.height));
      if (escala === 1 && arq.size <= 1024 * 1024) { img.close?.(); return arq; }
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      img.close?.();
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
      if (blob && blob.size < arq.size) return new File([blob], arq.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch { /* se o navegador não conseguir reduzir, envia a original */ }
    return arq;
  }

  async function salvarFotosAcao(acao) {
    const removidas = fotosAcao.atuais.filter((x) => fotosAcao.removidas.has(x.id));
    if (removidas.length) {
      const { error } = await sb.from('acao_fotos').delete().in('id', removidas.map((x) => x.id));
      if (error) throw error;
      await sb.storage.from('fotos').remove(removidas.map((x) => x.arquivo));
    }
    const falhas = [];
    for (const nova of fotosAcao.novas) {
      const arq = await prepararFoto(nova.arquivo);
      if (arq.size > LIMITE_FOTO) { falhas.push(`${nova.arquivo.name} (passa de 5 MB)`); continue; }
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[arq.type];
      const caminho = `${nomeBase(acao.base_id)}/${acao.semana}/${acao.id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`;
      const up = await sb.storage.from('fotos').upload(caminho, arq, { contentType: arq.type, upsert: false });
      if (up.error) { falhas.push(`${nova.arquivo.name} (${traduzErro(up.error)})`); continue; }
      const { error } = await sb.from('acao_fotos').insert({ acao_id: acao.id, arquivo: caminho });
      if (error) { await sb.storage.from('fotos').remove([caminho]); falhas.push(`${nova.arquivo.name} (${traduzErro(error)})`); }
    }
    return falhas;
  }

  // Monta o registro a partir do formulário e valida antes de enviar
  function montar(aba, f) {
    const v = valores(f);
    const falta = (rotulo) => { throw new Error(`Preencha o campo ${rotulo}.`); };
    if (aba === 'bases') {
      const apelido = (v.apelido || '').trim().toUpperCase();
      if (!apelido) falta('Sigla');
      if (!/^[A-Z0-9]{2,10}$/.test(apelido)) throw new Error('Sigla deve ter de 2 a 10 letras maiúsculas ou números, sem espaços.');
      if (!v.uf) falta('UF');
      if (!v.municipio_id) falta('Cidade');
      return { apelido, municipio_id: Number(v.municipio_id), ativa: f.elements.ativa.checked };
    }
    if (aba === 'cipas') {
      const baseId = f.elements.base_id.value;
      if (!baseId) falta('Base');
      if (!v.tipo) falta('Tipo de CIPA');
      if (v.tipo === 'composta') {
        const eleitos = inteiro(v.eleitos), indicados = inteiro(v.indicados);
        if (!naoNegativo(eleitos) || !naoNegativo(indicados) || eleitos + indicados < 1) throw new Error('Informe a quantidade de Eleitos e Indicados (o total precisa ser maior que zero).');
        return { base_id: Number(baseId), tipo: 'composta', eleitos, indicados, designados: 0 };
      }
      const designados = inteiro(v.designados);
      if (!(Number.isInteger(designados) && designados >= 1)) throw new Error('Informe pelo menos 1 Designado.');
      return { base_id: Number(baseId), tipo: 'designada', eleitos: 0, indicados: 0, designados };
    }
    if (aba === 'temas') {
      if (!v.semana) falta('Semana');
      if (!v.tema?.trim()) falta('Tema');
      return { semana: v.semana, tema: v.tema.trim(), situacao: v.situacao };
    }
    if (aba === 'acoes') {
      if (!v.base_id) falta('Base');
      if (!v.semana) falta('Semana e tema');
      if (!v.data) falta('Data da ação');
      return { base_id: Number(v.base_id), semana: v.semana, data: v.data, descricao: v.descricao?.trim() || null };
    }
    if (aba === 'forum') {
      if (!v.data) falta('Data');
      if (!v.pauta?.trim()) falta('Pauta');
      return { data: v.data, horario: v.horario || null, pauta: v.pauta.trim(), formato: v.formato, situacao: v.situacao };
    }
    if (aba === 'perfis') {
      const nome = (v.nome || '').trim().replace(/\s+/g, ' ');
      if (!nome) falta('Nome do perfil');
      if (nome.length < 2) throw new Error('O nome do perfil precisa ter pelo menos 2 caracteres.');
      const permissoes = $$('[name=permissoes]:checked', f).map((i) => i.value);
      if (!permissoes.length) throw new Error('Marque pelo menos uma funcionalidade.');
      return { nome, descricao: v.descricao?.trim() || null, permissoes };
    }
    return {};
  }

  // Sincroniza a lista de bases presentes com o que foi marcado
  async function salvarPresenca(forumId, realizada, anteriores) {
    const marcadas = realizada ? new Set($$('[data-op-presenca] input:checked').map((i) => Number(i.value))) : new Set();
    const sair = anteriores.filter((id) => !marcadas.has(id));
    const entrar = [...marcadas].filter((id) => !anteriores.includes(id));
    if (sair.length) {
      const { error } = await sb.from('forum_bases').delete().eq('forum_id', forumId).in('base_id', sair);
      if (error) throw error;
    }
    if (entrar.length) {
      const { error } = await sb.from('forum_bases').insert(entrar.map((base_id) => ({ forum_id: forumId, base_id })));
      if (error) throw error;
    }
  }

  async function salvar(aba, f) {
    erroForm(f, '');
    const botao = $('button[type=submit]', f);
    try {
      const reg = montar(aba, f);
      const id = f.elements.id.value;
      botao.disabled = true;
      let falhas = [];

      if (aba === 'forum') {
        const anteriores = id ? estado.forum.find((r) => String(r.id) === id).forum_bases.map((x) => x.base_id) : [];
        const realizada = reg.situacao === 'Realizada';
        // Ao sair de "Realizada", a presença é apagada antes de mudar a situação (regra do banco)
        if (id && !realizada) await salvarPresenca(Number(id), false, anteriores);
        const res = id ? await sb.from('forum').update(reg).eq('id', id).select().single() : await sb.from('forum').insert(reg).select().single();
        if (res.error) throw res.error;
        if (realizada) await salvarPresenca(res.data.id, true, anteriores);
      } else {
        const tab = tabelaDe(aba);
        const res = id ? await sb.from(tab).update(reg).eq('id', id).select().single() : await sb.from(tab).insert(reg).select().single();
        if (res.error) throw res.error;
        if (aba === 'acoes') falhas = await salvarFotosAcao(res.data);
      }

      aviso(falhas.length ? 'A ação foi salva, mas estas fotos não foram enviadas: ' + falhas.join('; ') : '');
      toast('Salvo com sucesso.');
      limpar(aba);
      await carregarTudo();
    } catch (e) {
      erroForm(f, traduzErro(e));
    } finally {
      botao.disabled = false;
    }
  }

  async function excluir(aba, reg) {
    const nomes = {
      bases: `a base ${reg.apelido}`, cipas: `a CIPA da base ${reg.apelido} (a base sai do painel)`,
      temas: `o tema da semana ${dataBR(reg.semana)}`,
      acoes: `a ação de ${nomeBase(reg.base_id)} em ${dataBR(reg.data)}${reg.acao_fotos?.length ? ` e as ${reg.acao_fotos.length} fotos dela` : ''}`,
      forum: `a reunião de ${dataBR(reg.data)}`,
      perfis: `o perfil ${reg.nome}`
    };
    if (!window.confirm(`Confirma a exclusão de ${nomes[aba]}? Esta ação não pode ser desfeita.`)) return;
    const { error } = await sb.from(tabelaDe(aba)).delete().eq('id', aba === 'cipas' ? reg.cipa_id : reg.id);
    if (error) { aviso('Não foi possível excluir: ' + traduzErro(error)); return; }
    if (aba === 'acoes' && reg.acao_fotos.length) await sb.storage.from('fotos').remove(reg.acao_fotos.map((x) => x.arquivo));
    aviso('');
    toast('Excluído.');
    await carregarTudo();
  }

  // ---------- usuários ----------
  function mostrarCredencial(titulo, r) {
    const box = $('[data-credencial]');
    $('[data-credencial-titulo]').textContent = titulo;
    $('[data-credencial-usuario]').textContent = r.usuario;
    $('[data-credencial-senha]').textContent = r.senha_temporaria;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function criarUsuario(f) {
    erroForm(f, '');
    const v = valores(f);
    if (!v.nome?.trim() || !v.sobrenome?.trim()) { erroForm(f, 'Informe nome e sobrenome.'); return; }
    if (!v.perfil_id) { erroForm(f, 'Escolha o perfil de acesso.'); return; }
    const botao = $('button[type=submit]', f); botao.disabled = true;
    try {
      const r = await chamarFuncao({ acao: 'criar', nome: v.nome, sobrenome: v.sobrenome, perfil_id: Number(v.perfil_id) });
      f.reset();
      mostrarCredencial(`Usuário criado: ${v.nome.trim()} ${v.sobrenome.trim()}`, r);
      await carregarTudo();
    } catch (e) {
      erroForm(f, e.message);
    } finally {
      botao.disabled = false;
    }
  }

  async function resetarSenha(u) {
    if (!window.confirm(`Gerar nova senha temporária para ${u.usuario}? A senha atual deixa de funcionar e o bloqueio, se houver, é retirado.`)) return;
    try {
      const r = await chamarFuncao({ acao: 'resetar', user_id: u.user_id });
      trocarAba('usuarios');
      mostrarCredencial(`Nova senha temporária de ${u.nome} ${u.sobrenome}`, r);
      await carregarTudo();
    } catch (e) {
      aviso('Não foi possível resetar a senha: ' + e.message);
    }
  }

  async function alterarUsuario(u, mudanca) {
    const texto = 'perfil_id' in mudanca
      ? `Mudar o perfil de ${u.usuario} para ${nomePerfil(mudanca.perfil_id)}?`
      : `${mudanca.ativo ? 'Ativar' : 'Desativar'} o usuário ${u.usuario}?${mudanca.ativo ? '' : ' A pessoa não consegue mais entrar, mas o histórico é mantido.'}`;
    if (!window.confirm(texto)) return false;
    try {
      await chamarFuncao({ acao: 'alterar', user_id: u.user_id, ...mudanca });
      toast('Usuário alterado.');
      await carregarTudo();
      return true;
    } catch (e) {
      aviso('Não foi possível alterar o usuário: ' + e.message);
      return false;
    }
  }

  // ---------- requisitos da nova senha (marcados enquanto a pessoa digita) ----------
  function conferirRequisitos() {
    const f = $('#form-troca');
    const nova = f.elements.nova.value, repete = f.elements.repete.value;
    const req = {
      tamanho: nova.length >= 8 && nova.length <= 72,
      letra: /[A-Za-z]/.test(nova),
      numero: /[0-9]/.test(nova),
      iguais: nova.length > 0 && nova === repete
    };
    Object.entries(req).forEach(([k, ok]) => {
      const li = $(`[data-req="${k}"]`, f);
      li.classList.toggle('ok', ok);
      li.setAttribute('aria-label', `${li.textContent}: ${ok ? 'atendido' : 'pendente'}`);
    });
    return Object.values(req).every(Boolean);
  }

  // ---------- eventos ----------
  function ligarEventos() {
    $('#form-login').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const { usuario, senha } = valores(f);
      erroForm(f, '');
      if (!usuario?.trim() || !senha) { erroForm(f, 'Informe usuário e senha.'); return; }
      const botao = $('button', f); botao.disabled = true;
      try {
        const r = await chamarFuncao({ acao: 'entrar', usuario: usuario.trim().toLowerCase(), senha });
        const { error } = await sb.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
        if (error) throw error;
        f.reset();
      } catch (e) {
        erroForm(f, e.message);
      } finally {
        botao.disabled = false;
      }
    });

    $('#form-troca').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const { nova, repete } = valores(f);
      erroForm(f, '');
      if (!conferirRequisitos()) {
        erroForm(f, nova !== repete && nova.length >= 8 ? 'As duas senhas não são iguais.' : 'A nova senha ainda não atende a todos os requisitos da lista.');
        return;
      }
      const botao = $('button[type=submit]', f); botao.disabled = true;
      try {
        await chamarFuncao({ acao: 'trocar_senha', nova });
        f.reset();
        toast('Senha alterada.');
        await aoMudarSessao(sessaoAtual, true);
      } catch (e) {
        erroForm(f, e.message);
      } finally {
        botao.disabled = false;
      }
    });
    ['nova', 'repete'].forEach((n) => $('#form-troca').elements[n].addEventListener('input', conferirRequisitos));
    $('[data-mostrar-senha]').addEventListener('change', (e) => {
      ['nova', 'repete'].forEach((n) => { $('#form-troca').elements[n].type = e.target.checked ? 'text' : 'password'; });
    });
    $('[data-voltar]').addEventListener('click', () => aoMudarSessao(sessaoAtual, true));
    $('#trocar').addEventListener('click', () => abrirTroca(false));
    $('#sair').addEventListener('click', () => sb.auth.signOut());

    $$('#menu [data-aba]').forEach((b) => b.addEventListener('click', () => trocarAba(b.dataset.aba)));
    $('[data-sair-troca]').addEventListener('click', () => sb.auth.signOut());
    $('#abrir-menu').addEventListener('click', () => menuMovel(!$('#lateral').classList.contains('aberta')));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menuMovel(false); });

    $$('[data-form]').forEach((f) => {
      if (f.dataset.form === 'usuarios') {
        f.addEventListener('submit', (ev) => { ev.preventDefault(); criarUsuario(f); });
        return;
      }
      f.addEventListener('submit', (ev) => { ev.preventDefault(); salvar(f.dataset.form, f); });
      $('[data-cancelar]', f).addEventListener('click', () => limpar(f.dataset.form));
    });

    const fb = formDe('bases');
    fb.elements.apelido.addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase(); });
    fb.elements.uf.addEventListener('change', (e) => carregarCidades(e.target.value, null));

    const fc = formDe('cipas');
    fc.elements.tipo.addEventListener('change', atualizarTipoCipa);
    ['eleitos', 'indicados'].forEach((n) => fc.elements[n].addEventListener('input', atualizarTipoCipa));

    const fa = formDe('acoes');
    fa.elements.arquivos.addEventListener('change', (e) => adicionarFotos(e.target));
    // Ao escolher o tema, sugere a data da ação dentro daquela semana
    fa.elements.semana.addEventListener('change', (e) => { if (!fa.elements.data.value && e.target.value) fa.elements.data.value = e.target.value; });

    const ff = formDe('forum');
    ff.elements.situacao.addEventListener('change', atualizarPresenca);
    $('[data-op-presenca]').addEventListener('change', contarPresenca);
    $$('[data-marcar]', ff).forEach((b) => b.addEventListener('click', () => {
      $$('[data-op-presenca] input').forEach((i) => { i.checked = b.dataset.marcar === 'todas'; });
      contarPresenca();
    }));
    $('[data-filtro-acoes]').addEventListener('change', () => desenhar('acoes'));

    $('[data-copiar]').addEventListener('click', async () => {
      const txt = `Usuário: ${$('[data-credencial-usuario]').textContent}\nSenha temporária: ${$('[data-credencial-senha]').textContent}`;
      try { await navigator.clipboard.writeText(txt); toast('Copiado.'); } catch { toast('Não foi possível copiar. Anote manualmente.'); }
    });
    $('[data-fechar-credencial]').addEventListener('click', () => {
      $('[data-credencial]').hidden = true;
      $('[data-credencial-usuario]').textContent = ''; $('[data-credencial-senha]').textContent = '';
    });
  }

  iniciar();
})();
