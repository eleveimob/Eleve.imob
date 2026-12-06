import { createFileRoute } from "@tanstack/react-router";
import { PublicLegalLayout } from "@/components/legal/PublicLegalLayout";

const contactEmail = "empreendimentoseleve@gmail.com";

export const Route = createFileRoute("/politica-de-privacidade")({
  head: () => ({
    meta: [
      { title: "Política de Privacidade | ELEVE Gestão Imobiliária" },
      { name: "description", content: "Saiba como a ELEVE trata dados pessoais na plataforma imobiliária, no atendimento e nas integrações de backup, conforme a LGPD." },
      { property: "og:title", content: "Política de Privacidade | ELEVE" },
      { property: "og:description", content: "Informações públicas sobre privacidade, dados pessoais, Google Drive e direitos de titulares na ELEVE." },
    ],
  }),
  component: PrivacyPolicyPage,
});

function PrivacyPolicyPage() {
  return (
    <PublicLegalLayout
      document="privacy"
      title="Política de Privacidade"
      summary="Nosso compromisso é explicar, de forma transparente, como os dados pessoais são utilizados e protegidos nos serviços digitais da ELEVE."
    >
      <section className="space-y-3">
        <h2>1. Quem somos e a quem esta política se aplica</h2>
        <p>
          A <strong>ELEVE Gestão Imobiliária</strong> oferece uma plataforma de gestão imobiliária,
          utilizada por sua equipe e por pessoas autorizadas, além de canais de atendimento e
          funcionalidades relacionadas a imóveis, propostas, contratos e documentos.
          Esta política se aplica a dados pessoais tratados nesses serviços digitais.
        </p>
        <p>
          A função de controlador ou operador de dados depende de cada operação e da relação
          com os titulares. A ELEVE é responsável pelos tratamentos que determinar em seu
          próprio negócio, observada a Lei nº 13.709/2018 (LGPD).
        </p>
      </section>

      <section className="space-y-3">
        <h2>2. Quais dados podem ser tratados</h2>
        <ul>
          <li><strong>Identificação e contato:</strong> nome, e-mail, telefone, vínculo profissional, cargo e informações fornecidas em cadastros.</li>
          <li><strong>Acesso e segurança:</strong> identificadores de conta, permissões, registros de autenticação, horários e informações técnicas necessárias à prevenção de fraudes e ao funcionamento da plataforma.</li>
          <li><strong>Atendimento e interesse imobiliário:</strong> mensagens enviadas à equipe ou ao WhatsApp comercial, preferências de imóveis, localização de interesse, faixa de valor e histórico de solicitações.</li>
          <li><strong>Operações imobiliárias:</strong> dados de imóveis, propostas, vendas, locações, documentos e informações financeiras necessárias à atividade, conforme o contexto.</li>
          <li><strong>Documentos e assinaturas:</strong> arquivos, declarações, identificação ou outros registros fornecidos em processos em que sejam necessários e legalmente autorizados.</li>
          <li><strong>Dados técnicos:</strong> informações de navegador e dispositivo, registros de erro e mecanismos de sessão ou preferências locais utilizados para operar o serviço.</li>
        </ul>
        <p>
          Nem todas as categorias são solicitadas a todas as pessoas. O tratamento depende
          da funcionalidade utilizada, da necessidade e das permissões aplicáveis.
        </p>
      </section>

      <section className="space-y-3">
        <h2>3. Para que utilizamos os dados</h2>
        <ul>
          <li>Permitir cadastros, autenticação, controle de acesso e administração de usuários autorizados.</li>
          <li>Atender interessados, organizar contatos e indicar imóveis compatíveis com as informações fornecidas.</li>
          <li>Gerenciar propostas, contratos, assinaturas, atividades profissionais e rotinas operacionais.</li>
          <li>Proteger contas, investigar incidentes, manter a integridade do sistema e realizar cópias de segurança.</li>
          <li>Atender obrigações legais e regulatórias e exercer direitos em procedimentos administrativos ou judiciais.</li>
          <li>Melhorar a qualidade do serviço por meios proporcionais e compatíveis com a finalidade informada.</li>
        </ul>
        <p>
          Cada tratamento deve contar com uma base legal adequada, como execução de contrato
          ou procedimentos preliminares, obrigação legal, legítimo interesse quando cabível
          ou consentimento quando exigido. Consentimento não é presumido para todas as atividades.
        </p>
      </section>

      <section className="space-y-3">
        <h2>4. WhatsApp e atendimento com inteligência artificial</h2>
        <p>
          Os canais de atendimento podem utilizar automação e uma assistente virtual para
          entender pedidos, organizar informações e apresentar opções de imóveis com base
          no cadastro disponível. Mensagens podem ser processadas por serviços tecnológicos
          necessários ao atendimento e encaminhadas a profissionais responsáveis quando adequado.
        </p>
        <p>
          O atendimento automatizado não substitui a confirmação humana de disponibilidade,
          condições comerciais ou informações que não constem do cadastro. As comunicações
          pelo WhatsApp devem observar as regras aplicáveis da plataforma, incluindo solicitações
          de interrupção de mensagens.
        </p>
      </section>

      <section className="space-y-3">
        <h2>5. Compartilhamento e prestadores de serviço</h2>
        <p>
          Dados podem ser tratados por profissionais autorizados e por fornecedores necessários
          para autenticação, hospedagem, banco de dados, armazenamento, comunicações,
          assinatura eletrônica, atendimento e segurança, sempre de acordo com a finalidade
          da operação e os instrumentos jurídicos pertinentes.
        </p>
        <p>
          Entre os serviços tecnológicos que podem participar das operações estão o
          <strong> Supabase</strong> (autenticação e armazenamento), soluções da
          <strong> Meta/WhatsApp</strong>, provedores de inteligência artificial configurados
          para o atendimento e o <strong>Google Drive</strong> quando habilitado para cópias de segurança.
          Algumas operações podem envolver provedores ou infraestrutura localizados fora do Brasil;
          nesses casos, devem ser observados os mecanismos legais aplicáveis à transferência internacional.
        </p>
      </section>

      <section className="space-y-3">
        <h2>6. Uso de dados e permissões do Google Drive</h2>
        <p>
          Quando um administrador autoriza a integração com o Google Drive, o objetivo é
          armazenar e verificar <strong>cópias de segurança da plataforma ELEVE</strong>.
          A integração pode acessar metadados necessários da pasta escolhida e criar pastas
          e arquivos de backup nela, de acordo com as permissões concedidas à aplicação.
        </p>
        <p>
          A ELEVE não utiliza dados obtidos dessa integração para publicidade direcionada,
          venda de informações pessoais ou treinamento de modelos de inteligência artificial.
          O acesso ao Google é destinado à finalidade de backup descrita aqui e depende
          da autorização da conta responsável. Essa autorização pode ser revogada nas
          configurações de segurança da conta Google, o que poderá interromper a cópia externa.
        </p>
        <p>
          O conteúdo desses backups pode conter registros internos, documentos e dados pessoais
          já existentes na plataforma. Por isso, o destino externo deve permanecer privado,
          com permissões restritas e controles de acesso adequados. A criação de uma cópia
          externa não torna os documentos públicos.
        </p>
      </section>

      <section className="space-y-3">
        <h2>7. Armazenamento, segurança e conservação</h2>
        <p>
          A ELEVE adota controles técnicos e administrativos adequados ao contexto, incluindo
          autenticação, permissões de acesso e mecanismos de cópia de segurança. Nenhum serviço
          conectado à internet é imune a riscos; incidentes são tratados segundo a legislação aplicável.
        </p>
        <p>
          Os dados são conservados pelo período necessário às finalidades descritas e às
          obrigações legais, contratuais e de defesa de direitos. Cópias de segurança podem
          permanecer temporariamente após alterações ou exclusões na base principal,
          conforme os ciclos técnicos de retenção e as exigências legais.
        </p>
      </section>

      <section className="space-y-3">
        <h2>8. Cookies, sessão e preferências</h2>
        <p>
          A plataforma pode utilizar mecanismos de sessão, armazenamento local no navegador
          e tecnologias estritamente relacionadas a autenticação, segurança e preferências
          de interface. Eventuais tecnologias adicionais de medição ou terceiros devem
          respeitar a legislação e as configurações aplicáveis.
        </p>
      </section>

      <section className="space-y-3">
        <h2>9. Seus direitos segundo a LGPD</h2>
        <p>
          Conforme as condições legais aplicáveis, o titular pode solicitar confirmação
          de tratamento, acesso, correção, anonimização, bloqueio ou eliminação de dados
          inadequados ou excessivos, portabilidade, informações sobre compartilhamento,
          revogação de consentimento e revisão de decisões quando assegurada pela legislação.
          Algumas solicitações podem depender de verificação de identidade ou estar sujeitas
          a hipóteses legais de conservação.
        </p>
      </section>

      <section className="space-y-3">
        <h2>10. Como entrar em contato</h2>
        <p>
          Para dúvidas sobre esta política ou solicitações relacionadas a dados pessoais,
          entre em contato com a ELEVE pelo e-mail
          {" "}<a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
          Poderemos solicitar informações proporcionais para confirmar a identidade do
          solicitante, sem pedir senhas.
        </p>
      </section>

      <section className="space-y-3">
        <h2>11. Atualizações desta política</h2>
        <p>
          O texto pode ser atualizado para refletir alterações dos serviços, da legislação
          ou dos fornecedores. A versão publicada informará a data da última atualização.
          Alterações relevantes serão comunicadas pelos meios adequados quando exigido.
        </p>
      </section>
    </PublicLegalLayout>
  );
}
