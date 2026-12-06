-- Links úteis iniciais da imobiliária (a tabela estava vazia em produção).
-- O nome, a descrição e o endereço continuam editáveis pelo gestor na página Links úteis.
-- O logo de cada card vem do próprio sistema (public/links) pelo domínio do site.
INSERT INTO public.useful_links (title, description, url, position)
SELECT v.title, v.description, v.url, v.position
FROM (VALUES
  ('Tabelionato de Notas de Caraguatatuba', 'Tabela de preços de escrituras e atos notariais', 'https://www.tabeliaocaragua.com.br/cartorio/tn/tn-tabela-precos', 1),
  ('Sabesp – Troca de titularidade', 'Água e esgoto: transferência de titularidade', 'https://novaagenciavirtual.sabesp.com.br/personal/services/change-ownership', 2),
  ('EDP – Troca de titularidade', 'Energia elétrica: transferência de titularidade', 'https://www.edponline.com.br/servicos-externos/troca-de-titularidade', 3),
  ('ITBI – Prefeitura de Caraguatatuba', 'Emissão e consulta do ITBI', 'https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/arrecadacao/itbi/itbi_login.php', 4),
  ('Certidão de Valor Venal', 'Prefeitura de Caraguatatuba', 'https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/arrecadacao/baw/certidaoValorVenal.php', 5),
  ('Pagamento online – Prefeitura de Caraguatatuba', 'Pagamento de tributos e taxas municipais', 'https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/pagamento_online/index.php', 6),
  ('Certidão de Débitos Imobiliários', 'Prefeitura de Caraguatatuba', 'https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/arrecadacao/baw/certidao.php', 7)
) AS v(title, description, url, position)
WHERE NOT EXISTS (SELECT 1 FROM public.useful_links);
