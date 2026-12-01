// Tela de cadastro do Painel CIPA Azul.
// Lê e grava no Supabase. As regras de negócio também estão no banco (schema.sql),
// então as validações daqui servem para orientar quem preenche, não para proteger.
(() => {
  'use strict';

  const cfg = window.CIPA_CONFIG || {};
  const $ = (sel, raiz = document) => raiz.querySelector(sel);
  const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];
  const TIPOS_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
  const LIMITE_FOTO = 5 * 1024 * 1024;

  const estado = { bases: [], temas: [], acoes: [], forum: [], fotos: [] };
  let sb = null;

  // ---------- utilidades ----------
  const el = (tag, attrs = {}, ...filhos) => {
    const e = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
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

  // Traduz erros do banco para mensagens que o usuário entende
  const MSG_RESTRICAO = {
    bases_composto_ou_designado: 'Base com Compostos deve ter Designados = 0. Base sem Compostos precisa ter pelo menos 1 Designado.',
    bases_apelido_check: 'Sigla deve ter de 2 a 10 letras maiúsculas ou números, sem espaços.',
    bases_apelido_key: 'Já existe uma base com esta sigla.',
    temas_semana_key: 'Já existe um tema cadastrado para esta semana.',
    temas_uma_semana_atual: 'Só pode haver um tema com situação "Semana atual". Mude o anterior para "Realizado" primeiro.',
    acoes_base_id_semana_key: 'Já existe registro de ações desta base nesta semana. Edite o registro existente.',
    forum_presenca_so_realizada: 'Bases presentes só pode ser preenchido em reunião Realizada.'
  };
  const traduzErro = (e) => {
    if (!e) return 'Erro desconhecido.';
    const txt = `${e.message || ''} ${e.details || ''}`;
    const chave = Object.keys(MSG_RESTRICAO).find((k) => txt.includes(k));
    if (chave) return MSG_RESTRICAO[chave];
    if (e.code === '23503') return 'Este registro está ligado a outros (ações ou fotos). Remova ou altere os vínculos antes.';
    if (e.code === '23505') return 'Registro repetido: já existe um cadastro com estes dados.';
    if (e.code === '23514') return 'Algum valor não atende às regras do cadastro. Confira os campos.';
    if (e.code === '42501' || /row-level security/i.test(txt)) return 'Seu usuário não tem permissão para alterar os dados.';
    if (/Failed to fetch|NetworkError/i.test(txt)) return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
    return e.message || String(e);
  };

  const valores = (form) => Object.fromEntries(new FormData(form).entries());
  const inteiro = (v) => (v === '' || v === undefined || v === null ? null : Number.parseInt(v, 10));
  // Atenção: em JavaScript null >= 0 é true, por isso a checagem usa Number.isInteger
  const naoNegativo = (n) => Number.isInteger(n) && n >= 0;
  const erroForm = (form, msg) => { $('[data-erro]', form).textContent = msg || ''; };

  // ---------- inicialização ----------
  async function iniciar() {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) {
      $('#tela-config').hidden = false;
      return;
    }
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    $('[data-ufs]').append(el('option', { value: '', text: 'Selecione' }), ...UFS.map((u) => el('option', { value: u, text: u })));
    ligarEventos();
    const { data } = await sb.auth.getSession();
    await aoMudarSessao(data.session);
    // setTimeout evita chamar o banco dentro do próprio aviso de login (recomendação do Supabase)
    sb.auth.onAuthStateChange((_ev, sessao) => { setTimeout(() => aoMudarSessao(sessao), 0); });
  }

  let sessaoAtual = null;
  async function aoMudarSessao(sessao) {
    if ((sessao?.user?.id || null) === (sessaoAtual?.user?.id || null) && sessaoAtual !== null) return;
    sessaoAtual = sessao;
    const logado = !!sessao;
    $('#tela-login').hidden = logado;
    $('#tela-app').hidden = true;
    $('#sair').hidden = !logado;
    $('#usuario').hidden = !logado;
    aviso('');
    if (!logado) return;
    $('#usuario').textContent = sessao.user.email;
    const { data, error } = await sb.from('administradores').select('nome').eq('user_id', sessao.user.id).maybeSingle();
    if (error || !data) {
      aviso('Seu usuário entrou, mas não está cadastrado como administrador. Peça a inclusão na tabela "administradores".');
      return;
    }
    $('#usuario').textContent = `${data.nome} (${sessao.user.email})`;
    $('#tela-app').hidden = false;
    await carregarTudo();
  }

  async function carregarTudo() {
    try {
      const [b, t, a, f, ft] = await Promise.all([
        sb.from('bases').select('*').order('apelido'),
        sb.from('temas').select('*').order('semana', { ascending: false }),
        sb.from('acoes').select('*').order('semana', { ascending: false }),
        sb.from('forum').select('*').order('data', { ascending: false }),
        sb.from('fotos').select('*').order('semana', { ascending: false })
      ]);
      for (const r of [b, t, a, f, ft]) if (r.error) throw r.error;
      Object.assign(estado, { bases: b.data, temas: t.data, acoes: a.data, forum: f.data, fotos: ft.data });
      preencherOpcoes();
      ['bases', 'temas', 'acoes', 'forum', 'fotos'].forEach(desenhar);
    } catch (e) {
      aviso('Não foi possível carregar os dados: ' + traduzErro(e));
    }
  }

  function preencherOpcoes() {
    $$('[data-op-bases]').forEach((s) => {
      const atual = s.value;
      s.replaceChildren(...(s.hasAttribute('data-com-todas') ? [el('option', { value: '', text: 'Todas' })] : [el('option', { value: '', text: 'Selecione' })]),
        ...estado.bases.map((b) => el('option', { value: b.id, text: `${b.apelido} · ${b.cidade}/${b.uf}${b.ativa ? '' : ' (inativa)'}` })));
      s.value = atual;
    });
    $$('[data-op-temas]').forEach((s) => {
      const atual = s.value;
      s.replaceChildren(el('option', { value: '', text: 'Selecione' }),
        ...estado.temas.map((t) => el('option', { value: t.semana, text: `${dataBR(t.semana)} · ${t.tema}` })));
      s.value = atual;
    });
  }

  const nomeBase = (id) => estado.bases.find((b) => b.id === id)?.apelido || '?';
  const nomeTema = (semana) => estado.temas.find((t) => t.semana === semana)?.tema || '';
  const urlFoto = (arquivo) => `${cfg.supabaseUrl}/storage/v1/object/public/fotos/${arquivo.split('/').map(encodeURIComponent).join('/')}`;

  // ---------- listas ----------
  function tabela(tbl, cabecalho, linhas, vazio) {
    tbl.replaceChildren();
    if (!linhas.length) { tbl.append(el('caption', { class: 'vazio', text: vazio })); return; }
    tbl.append(el('thead', {}, el('tr', {}, cabecalho.map(([t, cls]) => el('th', { class: cls || '', text: t })))));
    tbl.append(el('tbody', {}, linhas));
  }
  const botoesLinha = (aba, reg) => el('td', { class: 'acoes-linha' },
    el('button', { type: 'button', class: 'btn btn-claro btn-mini', text: 'Editar', onclick: () => editar(aba, reg) }),
    el('button', { type: 'button', class: 'btn btn-perigo btn-mini', text: 'Excluir', onclick: () => excluir(aba, reg) }));

  function desenhar(aba) {
    const tbl = $(`[data-lista="${aba}"]`);
    if (aba === 'bases') {
      tabela(tbl, [['Base'], ['Cidade'], ['UF'], ['Tipo'], ['Eleitos', 'n'], ['Indicados', 'n'], ['Designados', 'n'], ['Situação'], ['']],
        estado.bases.map((b) => el('tr', {},
          el('td', {}, el('b', { text: b.apelido })), el('td', { text: b.cidade }), el('td', { text: b.uf }),
          el('td', {}, el('span', { class: 'selo', text: b.eleitos + b.indicados > 0 ? 'Composta' : 'Designado' })),
          el('td', { class: 'n', text: b.eleitos }), el('td', { class: 'n', text: b.indicados }), el('td', { class: 'n', text: b.designados }),
          el('td', {}, el('span', { class: 'selo' + (b.ativa ? '' : ' cinza'), text: b.ativa ? 'Ativa' : 'Inativa' })),
          botoesLinha('bases', b))), 'Nenhuma base cadastrada.');
    }
    if (aba === 'temas') {
      tabela(tbl, [['Semana'], ['Tema'], ['Situação'], ['']],
        estado.temas.map((t) => el('tr', {}, el('td', { text: dataBR(t.semana) }), el('td', { text: t.tema }),
          el('td', {}, el('span', { class: 'selo', text: t.situacao })), botoesLinha('temas', t))), 'Nenhum tema cadastrado.');
    }
    if (aba === 'acoes') {
      const filtro = $('[data-filtro-acoes]').value;
      const lista = estado.acoes.filter((a) => !filtro || String(a.base_id) === filtro);
      tabela(tbl, [['Semana'], ['Tema'], ['Base'], ['Ações', 'n'], ['Fotos', 'n'], ['']],
        lista.map((a) => el('tr', {}, el('td', { text: dataBR(a.semana) }), el('td', { text: nomeTema(a.semana) }),
          el('td', {}, el('b', { text: nomeBase(a.base_id) })), el('td', { class: 'n', text: a.quantidade }), el('td', { class: 'n', text: a.fotos }),
          botoesLinha('acoes', a))), 'Nenhuma ação registrada.');
    }
    if (aba === 'forum') {
      tabela(tbl, [['Data'], ['Pauta'], ['Formato'], ['Situação'], ['Bases presentes', 'n'], ['']],
        estado.forum.map((f) => el('tr', {}, el('td', { text: dataBR(f.data) }), el('td', { text: f.pauta }), el('td', { text: f.formato }),
          el('td', {}, el('span', { class: 'selo', text: f.situacao })), el('td', { class: 'n', text: f.bases_presentes ?? '' }),
          botoesLinha('forum', f))), 'Nenhuma reunião cadastrada.');
    }
    if (aba === 'fotos') {
      tabela(tbl, [['Imagem'], ['Semana'], ['Tema'], ['Base'], ['Ícone'], ['']],
        estado.fotos.map((f) => el('tr', {},
          el('td', {}, f.arquivo ? el('img', { class: 'miniatura', src: urlFoto(f.arquivo), alt: 'Miniatura', loading: 'lazy' }) : el('span', { class: 'selo cinza', text: 'Ilustração' })),
          el('td', { text: dataBR(f.semana) }), el('td', { text: nomeTema(f.semana) }), el('td', {}, el('b', { text: nomeBase(f.base_id) })),
          el('td', { text: f.icone }), botoesLinha('fotos', f))), 'Nenhuma foto cadastrada.');
    }
  }

  async function desenharHistorico() {
    const tbl = $('[data-lista="historico"]');
    const { data, error } = await sb.from('historico').select('*').order('id', { ascending: false }).limit(100);
    if (error) { aviso('Não foi possível carregar o histórico: ' + traduzErro(error)); return; }
    const OP = { INSERT: 'Inclusão', UPDATE: 'Alteração', DELETE: 'Exclusão' };
    const resumo = (h) => {
      const d = h.depois || h.antes || {};
      return d.apelido || d.tema || d.pauta || (d.semana ? `semana ${dataBR(d.semana)}` : '') || '';
    };
    tabela(tbl, [['Quando'], ['Cadastro'], ['Operação'], ['Registro'], ['Usuário']],
      data.map((h) => el('tr', {}, el('td', { text: dataHoraBR(h.quando) }), el('td', { text: h.tabela }), el('td', { text: OP[h.operacao] || h.operacao }),
        el('td', { text: resumo(h) }), el('td', { text: h.usuario ? h.usuario.slice(0, 8) : '' }))), 'Nenhuma alteração registrada.');
  }

  // ---------- formulários ----------
  const formDe = (aba) => $(`[data-form="${aba}"]`);
  const TITULOS = {
    bases: ['Nova base', 'Editar base'], temas: ['Novo tema', 'Editar tema'], acoes: ['Registrar ações da semana', 'Editar ações'],
    forum: ['Nova reunião do Fórum', 'Editar reunião'], fotos: ['Nova foto de destaque', 'Editar foto']
  };

  function limpar(aba) {
    const f = formDe(aba);
    f.reset();
    f.elements.id.value = '';
    erroForm(f, '');
    $('[data-titulo]', f.closest('.cartao')).textContent = TITULOS[aba][0];
    if (aba === 'bases') atualizarTipoBase();
    if (aba === 'forum') atualizarPresenca();
  }

  function editar(aba, reg) {
    const f = formDe(aba);
    limpar(aba);
    f.elements.id.value = reg.id;
    $('[data-titulo]', f.closest('.cartao')).textContent = TITULOS[aba][1];
    if (aba === 'bases') {
      ['apelido', 'cidade', 'uf', 'eleitos', 'indicados', 'designados', 'latitude', 'longitude'].forEach((k) => { f.elements[k].value = reg[k]; });
      f.elements.ativa.checked = reg.ativa;
      f.querySelector(`input[name=tipo][value=${reg.eleitos + reg.indicados > 0 ? 'composta' : 'designada'}]`).checked = true;
      if (reg.designados === 0) f.elements.designados.value = 1;
      atualizarTipoBase();
    } else if (aba === 'temas') {
      ['semana', 'tema', 'situacao'].forEach((k) => { f.elements[k].value = reg[k]; });
    } else if (aba === 'acoes') {
      ['base_id', 'semana', 'quantidade', 'fotos'].forEach((k) => { f.elements[k].value = reg[k]; });
    } else if (aba === 'forum') {
      ['data', 'pauta', 'formato', 'situacao'].forEach((k) => { f.elements[k].value = reg[k]; });
      f.elements.bases_presentes.value = reg.bases_presentes ?? '';
      atualizarPresenca();
    } else if (aba === 'fotos') {
      ['base_id', 'semana', 'icone'].forEach((k) => { f.elements[k].value = reg[k]; });
    }
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function atualizarTipoBase() {
    const f = formDe('bases');
    const tipo = f.querySelector('input[name=tipo]:checked').value;
    $$('[data-tipo-campos]', f).forEach((fs) => { fs.hidden = fs.dataset.tipoCampos !== tipo; });
    const c = (inteiro(f.elements.eleitos.value) || 0) + (inteiro(f.elements.indicados.value) || 0);
    f.elements.compostos.value = c;
  }

  function atualizarPresenca() {
    const f = formDe('forum');
    const realizada = f.elements.situacao.value === 'Realizada';
    f.elements.bases_presentes.disabled = !realizada;
    if (!realizada) f.elements.bases_presentes.value = '';
  }

  // Monta o registro a partir do formulário e valida antes de enviar
  function montar(aba, f) {
    const v = valores(f);
    const falta = (rotulo) => { throw new Error(`Preencha o campo ${rotulo}.`); };
    if (aba === 'bases') {
      const apelido = (v.apelido || '').trim().toUpperCase();
      if (!apelido) falta('Sigla');
      if (!/^[A-Z0-9]{2,10}$/.test(apelido)) throw new Error('Sigla deve ter de 2 a 10 letras maiúsculas ou números, sem espaços.');
      if (!v.cidade?.trim()) falta('Cidade');
      if (!v.uf) falta('UF');
      const composta = v.tipo === 'composta';
      const eleitos = composta ? inteiro(v.eleitos) : 0;
      const indicados = composta ? inteiro(v.indicados) : 0;
      const designados = composta ? 0 : inteiro(v.designados);
      if (composta && (!naoNegativo(eleitos) || !naoNegativo(indicados) || eleitos + indicados < 1)) throw new Error('Informe a quantidade de Eleitos e Indicados (o total precisa ser maior que zero).');
      if (!composta && !(Number.isInteger(designados) && designados >= 1)) throw new Error('Base com Designado precisa ter pelo menos 1 Designado.');
      const lat = Number.parseFloat(v.latitude), lon = Number.parseFloat(v.longitude);
      if (!(lat >= -34 && lat <= 6)) throw new Error('Latitude fora do Brasil (use valores entre -34 e 6).');
      if (!(lon >= -74 && lon <= -28)) throw new Error('Longitude fora do Brasil (use valores entre -74 e -28).');
      return { apelido, cidade: v.cidade.trim(), uf: v.uf, eleitos, indicados, designados, latitude: lat, longitude: lon, ativa: f.elements.ativa.checked };
    }
    if (aba === 'temas') {
      if (!v.semana) falta('Semana');
      if (!v.tema?.trim()) falta('Tema');
      return { semana: v.semana, tema: v.tema.trim(), situacao: v.situacao };
    }
    if (aba === 'acoes') {
      if (!v.base_id) falta('Base');
      if (!v.semana) falta('Semana e tema');
      const quantidade = inteiro(v.quantidade), fotos = inteiro(v.fotos);
      if (!naoNegativo(quantidade)) falta('Ações realizadas');
      if (!naoNegativo(fotos)) falta('Fotos enviadas');
      return { base_id: Number(v.base_id), semana: v.semana, quantidade, fotos };
    }
    if (aba === 'forum') {
      if (!v.data) falta('Data');
      if (!v.pauta?.trim()) falta('Pauta');
      const realizada = v.situacao === 'Realizada';
      const presentes = realizada ? inteiro(v.bases_presentes) : null;
      if (realizada && !naoNegativo(presentes)) falta('Bases presentes');
      return { data: v.data, pauta: v.pauta.trim(), formato: v.formato, situacao: v.situacao, bases_presentes: presentes };
    }
    if (aba === 'fotos') {
      if (!v.base_id) falta('Base');
      if (!v.semana) falta('Semana e tema');
      return { base_id: Number(v.base_id), semana: v.semana, icone: v.icone };
    }
    return {};
  }

  async function salvar(aba, f) {
    erroForm(f, '');
    const botao = $('button[type=submit]', f);
    let enviado = null;
    try {
      const reg = montar(aba, f);
      const id = f.elements.id.value;
      botao.disabled = true;

      if (aba === 'fotos') {
        const arq = f.elements.arquivo.files[0];
        if (arq) {
          if (!TIPOS_FOTO.includes(arq.type)) throw new Error('A imagem deve ser JPG, PNG ou WEBP.');
          if (arq.size > LIMITE_FOTO) throw new Error('A imagem passa de 5 MB. Reduza o tamanho e tente de novo.');
          const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[arq.type];
          const caminho = `${nomeBase(reg.base_id)}/${reg.semana}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${ext}`;
          const up = await sb.storage.from('fotos').upload(caminho, arq, { contentType: arq.type, upsert: false });
          if (up.error) throw up.error;
          reg.arquivo = caminho;
          enviado = caminho;
        }
      }

      const anterior = id ? estado[aba].find((r) => String(r.id) === id) : null;
      const res = id
        ? await sb.from(aba).update(reg).eq('id', id).select().single()
        : await sb.from(aba).insert(reg).select().single();
      if (res.error) throw res.error;

      // Ao trocar a imagem de uma foto, apaga a antiga do armazenamento
      if (aba === 'fotos' && enviado && anterior?.arquivo) await sb.storage.from('fotos').remove([anterior.arquivo]);
      enviado = null;

      aviso('');
      toast('Salvo com sucesso.');
      limpar(aba);
      await carregarTudo();
    } catch (e) {
      if (enviado) await sb.storage.from('fotos').remove([enviado]);
      erroForm(f, traduzErro(e));
    } finally {
      botao.disabled = false;
    }
  }

  async function excluir(aba, reg) {
    const nomes = {
      bases: `a base ${reg.apelido}`, temas: `o tema da semana ${dataBR(reg.semana)}`,
      acoes: `as ações de ${nomeBase(reg.base_id)} na semana ${dataBR(reg.semana)}`,
      forum: `a reunião de ${dataBR(reg.data)}`, fotos: `a foto de ${nomeBase(reg.base_id)} da semana ${dataBR(reg.semana)}`
    };
    if (!window.confirm(`Confirma a exclusão de ${nomes[aba]}? Esta ação não pode ser desfeita.`)) return;
    const { error } = await sb.from(aba).delete().eq('id', reg.id);
    if (error) { aviso('Não foi possível excluir: ' + traduzErro(error)); return; }
    if (aba === 'fotos' && reg.arquivo) await sb.storage.from('fotos').remove([reg.arquivo]);
    aviso('');
    toast('Excluído.');
    await carregarTudo();
  }

  // ---------- eventos ----------
  function ligarEventos() {
    $('#form-login').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      const { email, senha } = valores(f);
      erroForm(f, '');
      if (!email || !senha) { erroForm(f, 'Informe e-mail e senha.'); return; }
      const botao = $('button', f); botao.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: senha });
      botao.disabled = false;
      if (error) erroForm(f, /invalid/i.test(error.message) ? 'E-mail ou senha incorretos.' : traduzErro(error));
      else f.reset();
    });
    $('#sair').addEventListener('click', () => sb.auth.signOut());

    $$('.abas button').forEach((b) => b.addEventListener('click', () => {
      $$('.abas button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
      $$('[data-painel]').forEach((p) => { p.hidden = p.dataset.painel !== b.dataset.aba; });
      aviso('');
      if (b.dataset.aba === 'historico') desenharHistorico();
    }));

    $$('[data-form]').forEach((f) => {
      f.addEventListener('submit', (ev) => { ev.preventDefault(); salvar(f.dataset.form, f); });
      $('[data-cancelar]', f).addEventListener('click', () => limpar(f.dataset.form));
    });

    const fb = formDe('bases');
    $$('input[name=tipo]', fb).forEach((r) => r.addEventListener('change', atualizarTipoBase));
    ['eleitos', 'indicados'].forEach((n) => fb.elements[n].addEventListener('input', atualizarTipoBase));
    fb.elements.apelido.addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase(); });
    formDe('forum').elements.situacao.addEventListener('change', atualizarPresenca);
    $('[data-filtro-acoes]').addEventListener('change', () => desenhar('acoes'));
  }

  iniciar();
})();
