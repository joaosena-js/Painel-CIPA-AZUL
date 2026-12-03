# Painel CIPA Azul

Sistema simples, sem build, que roda na Vercel:

- `public/index.html`: o painel (visualização).
- `public/admin.html`: a tela de cadastro, com login por usuário (nome.sobrenome), para alimentar bases, CIPA, temas, ações com fotos e fórum.
- Banco de dados, login, função de usuários e armazenamento das fotos no **Supabase** (plano gratuito atende um piloto).

Sem o Supabase configurado, o painel continua funcionando com os dados de exemplo da pasta `public/data/`.

## Estrutura

```
public/                              tudo o que é publicado na Vercel
  index.html                         painel
  admin.html                         tela de cadastro
  config.js                          endereço e chave pública do Supabase (preencher)
  assets/admin.js, admin.css         código da tela de cadastro
  assets/supabase-js-2.119.0.umd.js  biblioteca oficial do Supabase (local, sem CDN)
  assets/d3.v7.9.0.min.js            biblioteca dos gráficos
  assets/mapa_brasil.json            contorno dos estados
  data/*.json                        dados de exemplo (usados só sem Supabase)
supabase/municipios.sql              cidades do IBGE com latitude e longitude (rodar primeiro)
supabase/schema.sql                  cria tabelas, regras, permissões, histórico e bucket de fotos
supabase/migracao_v2.sql             atualiza um banco da versão 1 para a versão 2
supabase/migracao_v3.sql             atualiza um banco da versão 2 para a versão 3 (perfis de acesso e horário do Fórum)
supabase/functions/usuarios/         função de login, troca de senha e administração de usuários
supabase/dados_exemplo.sql           dados fictícios para testar (opcional)
ferramentas/                         modo antigo, sem banco: planilha + script que gera data/*.json
vercel.json                          publica a pasta public, sem build, com cabeçalhos de segurança
```

## 1. Criar o banco no Supabase

1. Crie uma conta em supabase.com e um projeto novo (região São Paulo, se disponível). Guarde a senha do banco.
2. Em **SQL Editor > New query**, rode `supabase/municipios.sql` e depois `supabase/schema.sql` (cole o conteúdo e clique em **Run**). Quem já tinha a versão 1 roda `municipios.sql`, `migracao_v2.sql` e `migracao_v3.sql`. Quem já tinha a versão 2 roda só `migracao_v3.sql`.
3. (Opcional) Para testar com dados fictícios, rode também `supabase/dados_exemplo.sql`.
4. Publique a função de usuários: **Edge Functions > Deploy a new function > Via Editor**, nome `usuarios`, cole o conteúdo de `supabase/functions/usuarios/index.ts` e publique. Depois, nos detalhes da função, desligue a verificação de JWT (opção "Verify JWT"), porque a própria função confere quem está logado.
5. Crie o primeiro administrador: **Authentication > Users > Add user > Create new user**, com seu e-mail e uma senha, marcando **Auto Confirm User**. Depois rode no SQL Editor (trocando os dados):

```sql
insert into public.perfis (user_id, usuario, email, nome, sobrenome, perfil_id, troca_senha)
select u.id, 'nome.sobrenome', u.email, 'Nome', 'Sobrenome', a.id, false
from auth.users u, public.perfis_acesso a
where u.email = 'email@exemplo.com' and a.administrador;
```

6. Em **Authentication > Sign In / Providers**, desative **Allow new users to sign up**. Só o administrador cria usuários.
7. Copie para `public/config.js`:
   - em `supabaseUrl`, a **Project URL** (`https://xxxx.supabase.co`), que aparece em **Project Settings > Data API** ou no botão **Connect**;
   - em `supabaseAnonKey`, a **Publishable key** (`sb_publishable_...`), em **Project Settings > API Keys**.

Nunca coloque a **Secret key** (`sb_secret_...`) nem a antiga `service_role` no `config.js` ou em qualquer arquivo do site. A função `usuarios` já recebe a chave secreta do próprio Supabase.

## 2. Publicar na Vercel

1. Crie um repositório privado no GitHub com o conteúdo desta pasta e faça o push.
2. Na Vercel: **Add New > Project**, importe o repositório. Framework Preset: **Other**. O `vercel.json` já define que a pasta publicada é `public` e que não há build.
3. Deploy. O painel fica em `https://seu-projeto.vercel.app/` e o cadastro em `https://seu-projeto.vercel.app/admin.html` (também há o link "Área de cadastro" no menu lateral).

Depois disso, os dados são atualizados pela tela de cadastro, sem novo deploy. Só é preciso publicar de novo quando o código mudar.

## 3. Usar a tela de cadastro

### Perfis de acesso

- **Administrador** (fixo): acesso a tudo, inclusive à tela **Perfis de acesso**.
- **Usuário** (criado pela migração): registra ações com fotos e altera ou exclui só as ações que registrou.
- O administrador cria outros perfis em **Perfis de acesso**, dando um nome e marcando as funcionalidades: Bases, CIPA, Temas semanais, Ações, Ações de todos, Fórum Nacional, Usuários e Histórico. O menu de cada pessoa mostra só o que o perfil dela libera, e o banco recusa gravações fora disso.
- Um perfil em uso não pode ser excluído. Quem tem a funcionalidade Usuários mas não é Administrador não consegue dar o perfil Administrador nem alterar contas de Administrador.

### Login e senhas

- O administrador cria o usuário na aba **Usuários** informando nome, sobrenome e perfil de acesso. O sistema gera o usuário `nome.sobrenome` (primeiro nome e último sobrenome, sem acentos; se já existir, recebe um número no final) e uma senha temporária no formato `Azul` + 4 números (ex.: `Azul4827`), mostrada uma única vez.
- No primeiro acesso, a pessoa entra com a senha temporária e é obrigada a criar a própria senha (mínimo de 8 caracteres, com letras e números; a tela marca cada requisito enquanto a pessoa digita). Enquanto não trocar, não consegue gravar nada.
- Depois de **5 senhas erradas seguidas** o usuário é bloqueado. O administrador usa **Resetar senha**, que gera uma nova senha temporária e retira o bloqueio.
- **Desativar** impede o acesso sem apagar o histórico da pessoa.

### Cadastros

Ordem no primeiro uso: **Bases**, **CIPA**, **Temas**, depois **Ações** e **Fórum**.

- **Bases**: sigla, UF e cidade. A posição no mapa vem da cidade, pela tabela de municípios do IBGE. Desmarcar "Base ativa" tira a base do painel sem apagar o histórico.
- **CIPA**: escolha a base e o tipo. Só depois de escolher o tipo aparecem os campos: Composta pede Eleitos e Indicados; Designado pede a quantidade de Designados. Cada base tem uma CIPA. Base sem CIPA não aparece no painel.
- **Temas**: um por semana (data da segunda-feira). Só um pode ficar como "Semana atual".
- **Ações**: uma linha por ação realizada, com base, tema da semana, data, descrição opcional e até 10 fotos anexadas. Fotos grandes são reduzidas no navegador antes do envio. As fotos anexadas alimentam a galeria do painel.
- **Fórum**: as bases presentes são marcadas numa lista, liberada quando a reunião está como Realizada.
- **Histórico**: as últimas 100 inclusões, alterações e exclusões, incluindo criação de usuários, resets e bloqueios.

## Regras de negócio garantidas pelo banco

Mesmo que alguém tente gravar direto pela API, o banco recusa:

- CIPA Composta sem Eleitos e Indicados ou com Designados; CIPA de Designado sem Designados ou com Eleitos e Indicados; duas CIPAs para a mesma base.
- Sigla repetida ou fora do padrão (2 a 10 letras maiúsculas ou números) e cidade fora da tabela de municípios.
- Mais de um tema como "Semana atual", ou dois temas na mesma semana.
- Bases presentes em reunião que não foi realizada.
- Exclusão de base ou tema que ainda tem CIPA, ações ou presença no fórum ligadas.
- Gravação por quem não tem perfil ativo, está bloqueado ou ainda não trocou a senha temporária; usuário alterando ação de outra pessoa (RLS).

Toda alteração fica registrada na tabela `historico`.

## Segurança e dados

- A chave publishable do `config.js` é pública por natureza. Quem protege os dados são as permissões (RLS) do `schema.sql`: sem login ninguém grava.
- O login passa pela função `usuarios`, que conta as tentativas erradas. Cada usuário criado por ela recebe um e-mail interno (`nome.sobrenome@usuarios.cipa-azul.local`) que só serve de identificador; nenhuma mensagem é enviada.
- O Supabase também limita tentativas de login por endereço de internet, o que dificulta tentar senhas direto pela API sem passar pela função.
- A leitura do painel está liberada sem login, porque mostra só números por base. Para exigir login também na leitura, troque `to anon, authenticated` por `to authenticated` nas políticas de leitura do `schema.sql` (o painel então precisaria de tela de login).
- O endereço da Vercel é público por padrão. Se o painel não puder ser aberto por qualquer pessoa, ative uma proteção de acesso em **Settings > Deployment Protection** e confira o que o plano da conta permite.
- Confirme com a Azul (Segurança do Trabalho e TI) se os dados podem ficar no Supabase e na Vercel, que são serviços externos à empresa.
- O sistema guarda nome e sobrenome de quem usa a tela de cadastro (tabela `perfis`, visível só para administradores). Não cadastre CPF, matrícula ou contatos, e não escreva nomes de pessoas na descrição das ações, que é pública no painel.
- Fotos com pessoas identificáveis exigem autorização de uso de imagem.
- Os planos gratuitos do Supabase e da Vercel têm limites de uso. Confira as páginas de preços antes de colocar em produção.

## Testar no computador

O painel e o cadastro precisam ser abertos por um servidor (com duplo clique o navegador bloqueia a leitura dos dados):

```
cd public
python -m http.server 8000
```

Abra http://localhost:8000 (painel) e http://localhost:8000/admin.html (cadastro).

## Modo sem banco (opcional)

A pasta `ferramentas/` tem a planilha `dados_cipa.xlsx` e o script `gerar_dados.py`, que geram os arquivos de `public/data/`. Use só se quiser apresentar o painel sem configurar o Supabase. Com o Supabase configurado, esses arquivos são ignorados.
