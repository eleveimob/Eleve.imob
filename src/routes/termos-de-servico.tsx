import { Link, createFileRoute } from "@tanstack/react-router";
import { PublicLegalLayout } from "@/components/legal/PublicLegalLayout";

const contactEmail = "empreendimentoseleve@gmail.com";

export const Route = createFileRoute("/termos-de-servico")({
  head: () => ({
    meta: [
      { title: "Termos de Serviço | ELEVE Gestão Imobiliária" },
      { name: "description", content: "Condições de uso da plataforma de gestão imobiliária ELEVE, regras de acesso, responsabilidade, atendimento e serviços integrados." },
      { property: "og:title", content: "Termos de Serviço | ELEVE" },
      { property: "og:description", content: "Regras e condições públicas de utilização da plataforma ELEVE Gestão Imobiliária." },
    ],
  }),
  component: TermsOfServicePage,
});

function TermsOfServicePage() {
  return (
    <PublicLegalLayout
      document="terms"
      title="Termos de Serviço"
      summary="Condições gerais para o acesso e a utilização da plataforma de gestão imobiliária e das funcionalidades digitais disponibilizadas pela ELEVE."
    >
      <section className="space-y-3">
        <h2>1. Sobre o serviço</h2>
        <p>
          A plataforma da <strong>ELEVE Gestão Imobiliária</strong> apoia atividades
          de gestão imobiliária, incluindo administração de imóveis, contatos, propostas,
          vendas, locações, documentos, atendimento e rotinas internas.
        </p>
        <p>
          O acesso à área administrativa é restrito aos usuários autorizados.
          A disponibilidade pública destes Termos e da Política de Privacidade
          não concede acesso ao sistema interno.
        </p>
      </section>

      <section className="space-y-3">
        <h2>2. Cadastro, aprovação e credenciais</h2>
        <p>
          O cadastro e o uso da plataforma podem depender de avaliação e aprovação
          pela gestão da ELEVE. As funções disponíveis variam conforme o perfil
          de acesso atribuído (por exemplo, corretor, gerente ou administrativo).
        </p>
        <p>
          O usuário deve fornecer informações verdadeiras, manter suas credenciais
          em sigilo, utilizar meios seguros de acesso e comunicar suspeitas de
          utilização indevida de sua conta. O acesso é pessoal e não deve ser
          compartilhado com terceiros sem autorização.
        </p>
      </section>

      <section className="space-y-3">
        <h2>3. Regras de utilização</h2>
        <ul>
          <li>Utilizar o sistema exclusivamente para finalidades profissionais e atividades autorizadas.</li>
          <li>Respeitar a legislação aplicável, as regras internas, a confidencialidade e os direitos de terceiros.</li>
          <li>Inserir e atualizar informações de imóveis, clientes, propostas e documentos com diligência e autorização adequada.</li>
          <li>Não tentar acessar áreas ou dados além das permissões concedidas.</li>
          <li>Não inserir conteúdo ilícito, enganoso, ofensivo, malicioso ou que infrinja direitos de propriedade intelectual.</li>
          <li>Não compartilhar ou exportar dados pessoais ou documentos sem fundamento e autorização apropriados.</li>
          <li>Não utilizar automações para enviar spam ou descumprir políticas de plataformas integradas.</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2>4. Informações imobiliárias e decisões comerciais</h2>
        <p>
          Os anúncios, valores, descrições, disponibilidades, condições de pagamento
          e demais informações dependem da atualização do cadastro e de confirmação
          junto aos responsáveis. A exibição de um imóvel no sistema não garante
          sua disponibilidade atual, reserva, aprovação de financiamento ou aceitação
          de uma proposta.
        </p>
        <p>
          Propostas, visitas, contratos e negociações seguem os procedimentos
          aplicáveis e exigem as confirmações ou aprovações pertinentes.
          Este serviço digital não substitui orientação jurídica ou financeira
          individualizada.
        </p>
      </section>

      <section className="space-y-3">
        <h2>5. Atendimento e ferramentas automatizadas</h2>
        <p>
          Alguns serviços podem utilizar mensagens automáticas, assistentes
          virtuais e ferramentas de inteligência artificial para organizar
          informações ou auxiliar no atendimento imobiliário. As respostas
          automáticas são apoio operacional e devem ser verificadas quando
          envolverem fatos não confirmados, valores, documentação, crédito
          ou compromissos comerciais.
        </p>
        <p>
          É possível solicitar atendimento humano pelos canais disponibilizados.
          Os contatos por WhatsApp devem respeitar as preferências do destinatário,
          as políticas da Meta e a legislação de proteção de dados.
        </p>
      </section>

      <section className="space-y-3">
        <h2>6. Documentos, assinaturas e arquivos</h2>
        <p>
          Quem inserir, disponibilizar ou assinar documentos deve ter legitimidade
          e autorização para fazê-lo. O usuário é responsável pela veracidade
          dos dados fornecidos e por verificar o conteúdo antes de confirmar
          uma operação. Documentos podem estar sujeitos a controles de acesso,
          prazos e requisitos específicos de cada operação.
        </p>
      </section>

      <section className="space-y-3">
        <h2>7. Integrações e serviços de terceiros</h2>
        <p>
          A plataforma pode depender de serviços externos para autenticação,
          hospedagem, armazenamento, comunicações e backups, incluindo Supabase,
          serviços da Meta/WhatsApp e Google Drive, quando configurados.
          O uso desses serviços também está sujeito às condições e políticas
          dos respectivos fornecedores.
        </p>
        <p>
          O Google Drive pode ser usado exclusivamente como destino autorizado
          para cópias de segurança da plataforma. A conexão exige autorização
          adequada da conta responsável, que pode revogá-la. A revogação pode
          impedir novos backups nesse destino sem afetar as demais obrigações
          e controles de conservação aplicáveis.
        </p>
      </section>

      <section className="space-y-3">
        <h2>8. Propriedade intelectual e conteúdos</h2>
        <p>
          A identidade visual, o software, os textos e os demais elementos da
          plataforma são protegidos na medida de seus respectivos direitos.
          A utilização do serviço não implica transferência de propriedade
          sobre o sistema, suas marcas ou tecnologias.
        </p>
        <p>
          Os documentos e dados inseridos continuam sujeitos aos direitos de
          seus legítimos titulares e às regras de confidencialidade, tratamento
          e acesso aplicáveis.
        </p>
      </section>

      <section className="space-y-3">
        <h2>9. Segurança, disponibilidade e backups</h2>
        <p>
          A ELEVE pode realizar manutenção, atualizações e medidas de segurança
          que afetem temporariamente algumas funcionalidades. Serão adotadas
          medidas compatíveis com a operação para proteger a integridade
          e a continuidade dos serviços, mas não se promete disponibilidade
          ininterrupta ou ausência absoluta de falhas.
        </p>
        <p>
          As cópias de segurança são mecanismos de proteção operacional e não
          dispensam a revisão dos documentos, dos dados ou das permissões
          de acesso por seus responsáveis.
        </p>
      </section>

      <section className="space-y-3">
        <h2>10. Suspensão e encerramento do acesso</h2>
        <p>
          O acesso poderá ser restringido ou encerrado em caso de desligamento,
          revogação de autorização, risco de segurança, descumprimento destes Termos
          ou outras hipóteses justificadas. O encerramento da conta não implica
          eliminação automática de dados cuja conservação seja necessária
          para obrigações legais ou defesa de direitos.
        </p>
      </section>

      <section className="space-y-3">
        <h2>11. Privacidade e direitos dos titulares</h2>
        <p>
          O tratamento de dados pessoais relacionado ao serviço é descrito na{" "}
          <Link to="/politica-de-privacidade">Política de Privacidade</Link>,
          que deve ser lida em conjunto com estes Termos. A LGPD e as demais normas
          aplicáveis prevalecem sobre disposições contrárias.
        </p>
      </section>

      <section className="space-y-3">
        <h2>12. Alterações, contato e legislação</h2>
        <p>
          Os Termos poderão ser atualizados para refletir modificações da
          plataforma, de sua operação ou das exigências legais. A versão
          publicada indicará sua data de atualização.
        </p>
        <p>
          Dúvidas e solicitações podem ser encaminhadas para{" "}
          <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
          Aplicam-se a legislação brasileira e os direitos legalmente assegurados
          aos usuários, consumidores e titulares de dados, conforme o caso.
        </p>
      </section>
    </PublicLegalLayout>
  );
}
