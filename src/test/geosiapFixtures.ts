// Páginas fictícias no formato do GeoSIAP de Caraguatatuba, só para os testes. Nenhum dado real.
// Página fictícia no formato de certidaoValorVenal.php (nenhum dado real).
export const CERTIDAO_FICTICIA = `
<div class="main-content">
  <div class="modal-content"><div class="modal-header"><h4>Modal</h4></div></div>
  <div class="content">
    <span class="nomePref">Prefeitura Municipal de Caraguatatuba</span>
    <h4>Certidão de Valor Venal - 2026</h4>
    <h5>Número: 100200/2026</h5>
    <table width="100%">
      <tr><td class="esquerda">Inscrição Cadastral:</td><td class="esquerda">00012345 - Situação: <b>Ativa</b></td></tr>
      <tr><td>Proprietário:</td><td>MARIA EXEMPLO DE TESTE</td></tr>
      <tr><td>Matrícula do Imóvel:</td><td>00001</td></tr>
      <tr><td>C.E.P:</td><td>11660000</td></tr>
      <tr><td>Área do Terreno:</td><td>250,00m&sup2;</td></tr>
      <tr><td>Área Construída:</td><td>80,50m²</td></tr>
      <tr><td>Quadra:</td><td>A</td></tr>
      <tr><td>Lote:</td><td>12</td></tr>
    </table>
    <p>Certificamos que o imóvel possui os valores venais abaixo.</p>
    <b><u>PARA FINS DE IPTU:</u></b>
    <p><b>Valor Venal do Terreno</b>: R$ 50.000,00 (<i>Cinquenta Mil Reais</i>)</p>
    <p><b>Valor Venal da Construção</b>: R$ 30.000,00 (<i>Trinta Mil Reais</i>)</p>
    <p><b>Valor Venal do Imóvel</b>: R$ 80.000,00 (<i>Oitenta Mil Reais</i>)</p>
    <b><u>PARA FINS DE ITBI:</u></b>
    <p><b>Valor Venal do Imóvel</b>: R$ 100.000,50 (<i>Cem Mil Reais e Cinquenta Centavos</i>)</p>
    Certidão emitida em <b>30/10/2026</b> ás <b>10:00:00h</b>.<br>
    Código de Controle da Certidão: <b>AAAA.1111.BBBB</b><br>
    Validade: <b>Vitalícia</b><br>
  </div>
</div>`;

export const PASSO2_FICTICIO = `
  <input name="email_vendedor" id="email_vendedor" value="isca@exemplo.test">
  <div class="tab-pane fade" id="passo2">
    <input class="form-control" name="rg_vendedor" type="text" id="rg_vendedor" value="12345678">
    <input class="form-control cpf_cnpj" name="cpf_cnpj_vendedor" type="text" id="cpf_cnpj_vendedor" maxlength="20" value="11144477735">
    <input class="form-control" name="telefone_vendedor" type="text" id="telefone_vendedor" value="(12) 99999-0000">
    <input class="form-control" name="email_vendedor" type="text" id="email_vendedor" value="">
  </div>`;
