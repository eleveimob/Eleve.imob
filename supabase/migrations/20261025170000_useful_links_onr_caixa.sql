-- Links úteis: Registradores (ONR) e Simulador Habitacional da Caixa.
INSERT INTO public.useful_links (title, description, url, position)
SELECT 'Registradores (ONR)', 'Central de certidões: peça e acompanhe certidões e matrículas de imóveis de todo o Brasil.', 'https://registradores.onr.org.br/',
       COALESCE((SELECT max(position) FROM public.useful_links), 0) + 1
WHERE NOT EXISTS (SELECT 1 FROM public.useful_links WHERE url = 'https://registradores.onr.org.br/');

INSERT INTO public.useful_links (title, description, url, position)
SELECT 'Simulador Habitacional Caixa', 'Simulador oficial de financiamento imobiliário da Caixa Econômica Federal.', 'https://habitacao.caixa.gov.br/siopiweb-quero-simular/',
       COALESCE((SELECT max(position) FROM public.useful_links), 0) + 1
WHERE NOT EXISTS (SELECT 1 FROM public.useful_links WHERE url = 'https://habitacao.caixa.gov.br/siopiweb-quero-simular/');
