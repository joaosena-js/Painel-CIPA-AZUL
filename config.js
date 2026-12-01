// Configuração do Supabase.
// supabaseUrl: Project URL (https://xxxx.supabase.co), em Project Settings > Data API ou no botão "Connect".
// supabaseAnonKey: chave pública do projeto. Hoje está a "anon" (legada, que o Supabase vai desativar em 2027).
//   Recomendado trocar pela "Publishable key" (sb_publishable_...), em Project Settings > API Keys.
// Essa chave pode ficar no navegador: quem protege os dados são as regras (RLS) do schema.sql.
// Nunca coloque aqui a "Secret key" (sb_secret_...) nem a "service_role".
window.CIPA_CONFIG = {
  supabaseUrl: 'https://mknnkzcoazuiehxgrtuc.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1rbm5remNvYXp1aWVoeGdydHVjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwODQ1ODEsImV4cCI6MjExMTY2MDU4MX0.-V7tKda1f8Q8kgsCo2N2F3lCtccsZTBpSVDseEApoJ4'
};
