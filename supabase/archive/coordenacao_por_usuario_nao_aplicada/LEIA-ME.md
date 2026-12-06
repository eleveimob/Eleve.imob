# Coordenação por usuário (não aplicada)

Estas três migrações descrevem um modelo de coordenação por **conta de usuário** (`coordinator_user_id`). Elas nunca foram aplicadas
no banco publicado, que usa o modelo por **corretor** (`coordinator_broker_id`, migração `20261031193137` e seguintes).
Foram arquivadas em novembro/2026 para que ninguém as rode por engano e crie dois modelos concorrentes de coordenação e de rateio.
