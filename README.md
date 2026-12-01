# Painel CIPA Azul

Sistema simples, sem build, que roda na Vercel:

- `public/index.html`: o painel (visualização).
- `public/admin.html`: a tela de cadastro, com login, para alimentar bases, temas, ações, fórum e fotos.
- Banco de dados, login e armazenamento das fotos no **Supabase** (plano gratuito atende um piloto).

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
supabase/schema.sql                  cria tabelas, regras, permissões, histórico e bucket de fotos
supabase/dados_exemplo.sql           dados fictícios para testar (opcional)
ferramentas/                         modo antigo, sem banco: planilha + script que gera data/*.json
vercel.json                          publica a pasta public, sem build, com cabeçalhos de segurança
```

## 1. Criar o banco no Supabase

1. Crie uma conta em supabase.com e um projeto novo (região São Paulo, se disponível). Guarde a senha do banco.
2. Abra **SQL Editor > New query**, cole o conteúdo de `supabase/schema.sql` e clique em **Run**.
3. (Opcional) Para testar com os dados fictícios, rode também `supabase/dados_exemplo.sql`.
4. Em **Authentication > Users > Add user**, crie o usuário de quem vai cadastrar (e-mail e senha).
5. No SQL Editor, autorize esse usuário como administrador (troque nome e e-mail):

```sql
insert into public.administradores (user_id, nome)
select id, 'Nome do responsável' from auth.users where email = 'email@exemplo.com';
```

6. Desative o cadastro público de contas nas configurações de autenticação do Supabase (opção de permitir novos usuários se inscreverem). Só quem você criar no passo 4 deve conseguir entrar.
7. Copie para `public/config.js`:
   - em `supabaseUrl`, a **Project URL** (`https://xxxx.supabase.co`), que aparece em **Project Settings > Data API** ou no botão **Connect**;
   - em `supabaseAnonKey`, a **Publishable key** (`sb_publishable_...`), em **Project Settings > API Keys**.

Nunca coloque a **Secret key** (`sb_secret_...`) nem a antiga `service_role` no `config.js` ou em qualquer arquivo do site.

## 2. Publicar na Vercel

1. Crie um repositório privado no GitHub com o conteúdo desta pasta e faça o push.
2. Na Vercel: **Add New > Project**, importe o repositório. Framework Preset: **Other**. O `vercel.json` já define que a pasta publicada é `public` e que não há build.
3. Deploy. O painel fica em `https://seu-projeto.vercel.app/` e o cadastro em `https://seu-projeto.vercel.app/admin.html` (também há o link "Área de cadastro" no menu lateral).

Depois disso, os dados são atualizados pela tela de cadastro, sem novo deploy. Só é preciso publicar de novo quando o código mudar.

## 3. Usar a tela de cadastro

Ordem recomendada no primeiro uso: **Bases**, depois **Temas**, depois **Ações**, **Fórum** e **Fotos** (ações e fotos dependem de base e tema já cadastrados).

- **Bases**: escolha o tipo. Composta pede Eleitos e Indicados (o total vira Compostos). Designado pede a quantidade de Designados. Desmarcar "Base ativa" tira a base do painel sem apagar o histórico.
- **Temas**: um por semana (data da segunda-feira). Só um pode ficar como "Semana atual".
- **Ações**: uma linha por base e semana, com a quantidade de ações e de fotos enviadas.
- **Fórum**: "Bases presentes" só é liberado quando a reunião está como Realizada.
- **Fotos**: destaques da galeria. Sem imagem, o painel mostra a ilustração do ícone escolhido. Imagens JPG, PNG ou WEBP de até 5 MB.
- **Histórico**: as últimas 100 inclusões, alterações e exclusões, com data e usuário.

## Regras de negócio garantidas pelo banco

Mesmo que alguém tente gravar direto pela API, o banco recusa:

- Base com Compostos (Eleitos + Indicados) com Designados diferente de 0, e base sem Compostos sem Designados.
- Sigla repetida ou fora do padrão (2 a 10 letras maiúsculas ou números), UF inválida, coordenadas fora do Brasil.
- Mais de um tema como "Semana atual", ou dois temas na mesma semana.
- Duas linhas de ações para a mesma base e semana.
- Bases presentes em reunião que não foi realizada.
- Exclusão de base ou tema que ainda tem ações ou fotos ligadas.
- Gravação por quem não está na tabela `administradores` (RLS).

Toda alteração fica registrada na tabela `historico`.

## Segurança e dados

- A chave publishable do `config.js` é pública por natureza. Quem protege os dados são as permissões (RLS) do `schema.sql`: sem login de administrador ninguém grava.
- A leitura do painel está liberada sem login, porque mostra só números por base. Para exigir login também na leitura, troque `to anon, authenticated` por `to authenticated` nas políticas de leitura do `schema.sql` (o painel então precisaria de tela de login).
- O endereço da Vercel é público por padrão. Se o painel não puder ser aberto por qualquer pessoa, ative uma proteção de acesso em **Settings > Deployment Protection** e confira o que o plano da conta permite.
- Confirme com a Azul (Segurança do Trabalho e TI) se os dados podem ficar no Supabase e na Vercel, que são serviços externos à empresa.
- Não cadastre nomes, CPF, matrícula ou contatos: o sistema foi feito para guardar só números por base.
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
