-- 238 · Campanha com imagem no topo
--
-- Pedido do Rodrigo (Growth Labs) em 24/12/2026: o disparo leva a arte da
-- promoção junto com o texto.
--
-- Guarda o endereço público da imagem (https, JPG ou PNG de até 5 MB). Em
-- branco, a campanha sai como sempre saiu: só texto e botões. A função
-- crm-campanhas usa o endereço para aprovar o modelo na Meta e em cada envio.
--
-- Só acrescenta uma coluna. Não muda campanha existente.

alter table public.crm_campanhas
  add column if not exists imagem_url text;

comment on column public.crm_campanhas.imagem_url is
  'Endereço público (https) da imagem que vai no topo da mensagem. Em branco = só texto.';

-- Para desfazer:
--   alter table public.crm_campanhas drop column if exists imagem_url;
