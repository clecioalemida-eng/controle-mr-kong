-- 240 · Campanha pode sair até 15 por minuto (antes, 3)
--
-- Pedido do Rodrigo (Growth Labs): pela API oficial não precisa segurar em 3
-- por minuto. A Meta aceita até 20 mensagens por segundo neste número; 15 por
-- minuto é folgado e deixa um disparo de 250 pessoas sair em 17 minutos.
--
-- É só o teto. O horário da campanha continua mandando: quem escolhe das 17:00
-- às 18:30 tem as mensagens espalhadas por igual nesse tempo.
--
-- Precisa da função crm-campanhas de 25/12/2026 ou mais nova. A antiga espera de
-- 8 a 15 s depois de cada mensagem, e 15 delas não cabem no minuto.

update public.crm_config set campanha_por_minuto = 15 where id = 1 and campanha_por_minuto = 3;

select campanha_por_minuto, campanha_por_dia from public.crm_config where id = 1;

-- Para desfazer:
--   update public.crm_config set campanha_por_minuto = 3 where id = 1;
