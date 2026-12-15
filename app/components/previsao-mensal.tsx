"use client";
import {useState} from "react";
import oficial from "@/public/relatorio_oficial_outubro2026.json";
import equipe from "@/public/consultores.json";
import clientes from "@/public/clientes_novos.json";
import historico from "@/public/historico_comissoes.json";
import {gerarFluxoEquipe,resumirPrevisaoMensal,type ClienteFinanceiro,type RecebimentoEquipe} from "@/lib/financeiro-equipe";
import cobranca from "@/public/relatorio_cobranca_resumo.json";

const dezembro = "2026-12";
const janeiro = "2027-01";
const corteNovembro = "2026-11-16";
// A cota que saiu do relatório de cobrança foi regularizada para este corte.
const pendenciasNovembro = new Set(cobranca.pendencias.map(p => p.cliente_id).filter(id => id !== "cli_025"));
const lancamentosOriginais = historico.lancamentos as (RecebimentoEquipe & {cliente_id?: string})[];
const temRelatorioOficialDezembro = lancamentosOriginais.some(l =>
 l.mes_recebimento === dezembro && ["confirmada", "recebida"].includes(l.status));
function taxaDaParcela(modalidade: string, parcela: number) {
 if (modalidade === "Veicular") return parcela <= 13 ? 0.1538 : 0;
 if (modalidade !== "Imóvel") return 0;
 if (parcela <= 10) return 0.1288;
 if (parcela <= 13) return 0.2374;
 return parcela === 15 ? 0.3 : 0;
}
const previsoesDoCorte: RecebimentoEquipe[] = temRelatorioOficialDezembro ? [] : clientes.flatMap(c => {
 if (c.situacao !== "Normal" || !c.data_venda || c.data_venda > corteNovembro || pendenciasNovembro.has(c.id)) return [];
 if (equipe.contratos.some(e => Number(e.grupo) === Number(c.grupo) && e.cota === c.cota)) return [];
 const anteriores = lancamentosOriginais.filter(l => l.cliente_id === c.id);
 if (anteriores.some(l => l.mes_recebimento === dezembro)) return [];
 const ultimaParcela = Math.max(c.ultima_parcela_comissao_recebida || 0, ...anteriores
  .filter(l => l.mes_recebimento && l.mes_recebimento < dezembro && ["prevista", "confirmada", "recebida"].includes(l.status))
  .map(l => l.numero_parcela || 0));
 const parcela = ultimaParcela + 1;
 const taxa = taxaDaParcela(c.tipo_produto, parcela);
 if (!taxa || !(c.credito > 0)) return [];
 return [{id: `previsao_corte_novembro_${c.id}`, grupo: c.grupo, cota: c.cota, num_contrato: c.num_contrato,
  numero_parcela: parcela, status: "prevista", valor_comissao: Math.round(c.credito * taxa) / 100,
  mes_recebimento: dezembro}];
});
const baseDaPrevisao = [...lancamentosOriginais.filter(l => l.mes_recebimento !== dezembro ||
 l.status !== "prevista" || !l.cliente_id || !pendenciasNovembro.has(l.cliente_id)), ...previsoesDoCorte];

const temRelatorioOficialJaneiro = baseDaPrevisao.some(l =>
 l.mes_recebimento === janeiro && ["confirmada", "recebida"].includes(l.status));
const oficialDezembro = historico.conciliacoes_oficiais.find(r => r.mes_recebimento === dezembro && "desconto_total" in r);
const brutoDezembro = lancamentosOriginais.filter(l => l.mes_recebimento === dezembro && l.status === "recebida")
 .reduce((s, l) => s + Math.round(l.valor_comissao * 100), 0) / 100;
const descontoDezembro = oficialDezembro && "desconto_total" in oficialDezembro ? Number(oficialDezembro.desconto_total) : 0;
const continuidadeJaneiro: RecebimentoEquipe[] = temRelatorioOficialJaneiro ? [] : clientes.flatMap(c => {
 if (c.situacao !== "Normal" || c.parcelas_atraso >= 3) return [];
 const pagamentos = (c as ClienteFinanceiro).pagamentos_mensais;
 const pago = pagamentos?.[dezembro]?.status === "paga";
 if (!pago && (pendenciasNovembro.has(c.id) || pagamentos?.[dezembro]?.status === "atrasada")) return [];
 const mesmaCota = (l: RecebimentoEquipe) => Number(l.grupo) === Number(c.grupo) && l.cota === c.cota;
 if (baseDaPrevisao.some(l => mesmaCota(l) && l.mes_recebimento === janeiro)) return [];
 if (equipe.contratos.some(e => Number(e.grupo) === Number(c.grupo) && e.cota === c.cota)) return [];
 const dezembroDaCota = baseDaPrevisao.filter(l => mesmaCota(l) && l.mes_recebimento === dezembro &&
  ["prevista", "confirmada", "recebida"].includes(l.status));
 if (!dezembroDaCota.length && !pago) return [];
 const anteriores = dezembroDaCota.length ? dezembroDaCota : baseDaPrevisao.filter(l =>
  mesmaCota(l) && l.mes_recebimento && l.mes_recebimento < janeiro &&
  ["confirmada", "recebida"].includes(l.status));
 const parcela = Math.max(0, ...anteriores.map(l => l.numero_parcela || 0)) + 1;
 const taxa = taxaDaParcela(c.tipo_produto, parcela);
 if (!taxa || !(c.credito > 0)) return [];
 return [{id: `previsao_continuidade_janeiro_${c.id}`, grupo:c.grupo, cota:c.cota, num_contrato:c.num_contrato,
  numero_parcela:parcela, status:"prevista", valor_comissao:Math.round(c.credito * taxa) / 100,
  mes_recebimento:janeiro}];
});
const lancamentosDaPrevisao = [...baseDaPrevisao, ...continuidadeJaneiro];

const money=(n:number)=>n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
function pagoEmDezembro(c: object) {
 return (c as Pick<ClienteFinanceiro, "pagamentos_mensais">).pagamentos_mensais?.[dezembro]?.status === "paga";
}
const cotasPagas = [
 ...clientes.filter(c => pagoEmDezembro(c as ClienteFinanceiro) &&
  !equipe.contratos.some(e => Number(e.grupo) === Number(c.grupo) && e.cota === c.cota))
  .map(c => ({nome:c.nome, grupo:c.grupo, cota:c.cota})),
 ...equipe.contratos.filter(c => "pagamentos_mensais" in c && pagoEmDezembro(c))
  .map(c => ({nome:c.cliente, grupo:c.grupo, cota:c.cota}))
].sort((a,b) => a.nome.localeCompare(b.nome,"pt-BR"));
function foiPaga(c: {grupo?: string; cota?: number}) {
 return cotasPagas.some(p => Number(p.grupo) === Number(c.grupo) && p.cota === c.cota);
}
export function PrevisaoMensal(){
 const [mes,setMes]=useState(janeiro);
 const fluxo=gerarFluxoEquipe(equipe.contratos,clientes as ClienteFinanceiro[],lancamentosDaPrevisao,equipe.repasses_confirmados,equipe.feriados_locais);
 const meses=[...new Set([...fluxo.map(r=>r.mes_recebimento),...lancamentosDaPrevisao.map(r=>r.mes_recebimento).filter((x):x is string=>Boolean(x))])].sort();
 const regularizacoes=historico.lancamentos.filter(x=>"regularizacao_informada" in x && x.regularizacao_informada && x.status==="prevista" && x.mes_recebimento===mes);
 const resumo=resumirPrevisaoMensal(mes,equipe.contratos,fluxo,lancamentosDaPrevisao,mes===oficial.mes_recebimento ? oficial.desconto_total : 0);
 const parcial = resumirPrevisaoMensal(janeiro, equipe.contratos, fluxo.filter(foiPaga), lancamentosDaPrevisao.filter(foiPaga));
 return <section className="panel" style={{borderTop:"3px solid #b89543",marginBottom:24}}>
  <div className="panel-heading"><div><span className="eyebrow">SEU DINHEIRO, SEPARADO DOS REPASSES</span><h2>Sua previsão de recebimento por mês</h2><p>Somente sua parte entra nesta previsão. O dinheiro dos consultores fica separado. Vendas do fechamento de novembro feitas após 16/11 entram a partir de janeiro.</p></div><label>Mês de recebimento<select aria-label="Mês da sua previsão líquida" value={mes} onChange={e=>setMes(e.target.value)}>{meses.map(m=><option key={m} value={m}>{m.split("-").reverse().join("/")}</option>)}</select></label></div>
  {mes===oficial.mes_recebimento && <div className="info-note"><strong>Relatório oficial de outubro/2026: confirmado a receber em novembro.</strong><p>Bruto {money(oficial.bruto)} · descontos Safra {money(oficial.desconto_total)} · líquido na matrícula {money(oficial.liquido_matricula)}. Do líquido, {money(oficial.repasse_consultores)} são dos consultores e {money(oficial.liquido_bauer)} ficam com você. Ainda não confirmado como dinheiro recebido em conta.</p><details><summary>Conferência do relatório oficial</summary><p>Comissões regulares: {money(oficial.comissoes_regulares)}. Ecommerce: {money(oficial.ecommerce)}, incluído separadamente no bruto. Marco: parcelas 8 e 9 de R$ 600,80 cada, prevalecendo sobre a estimativa. Ana Carolina: consta no relatório com venda em 15/10, incluída oficialmente em novembro.</p><p>Previsões ausentes no relatório, sem presumir falta de pagamento: {oficial.ausentes_previsao.map(x=>`${x.cliente} (${x.grupo}/${x.cota})`).join("; ")}.</p></details></div>}
  {regularizacoes.length>0 && <div className="info-note"><strong>Regularizações posteriores ao relatório oficial: {money(regularizacoes.reduce((s,x)=>s+x.valor_comissao,0))}</strong><p>Adicionadas à previsão deste mês por sua informação. Ainda não confirmadas como recebidas em conta.</p><ul>{regularizacoes.map(x=><li key={x.id}>{x.cliente} · grupo {x.grupo}, cota {x.cota} · parcela {x.numero_parcela}: {money(x.valor_comissao)}</li>)}</ul><p>Yasmin: cota cancelada, excluída das previsões. A lista de ausências acima preserva a conferência original do relatório.</p></div>}
  {mes === dezembro && !oficialDezembro && <div className="info-note"><strong>Corte de 16/11/2026</strong><p>As cotas ativas elegíveis entram na previsão de 05/12, com oito cotas pendentes fora do cálculo. O recebimento será conciliado após sua confirmação.</p></div>}
  {mes === janeiro && !temRelatorioOficialJaneiro && <div className="info-note"><strong>Pagamentos de dezembro informados até 14/12 · {cotasPagas.length} cotas</strong>
   <p>Previsão de 05/01 sobre essas cotas: {money(parcial.bruto_matricula_previsto)} na matrícula, {money(parcial.repasses_previstos)} em repasses e {money(parcial.sua_previsao)} para Ricardo e Natália.</p>
   <p>O total do mês abaixo também inclui estimativas sem pagamento informado.</p>
   <details><summary>Conferir pagamentos por cota</summary>
    <ul>{cotasPagas.map(c => <li key={c.grupo+"/"+c.cota}>{c.nome} · {c.grupo}/{c.cota}{Number(c.grupo)===12188 && c.cota===793 ? " · Novembro diluído. Outubro em aberto." : ""}</li>)}</ul>
   </details></div>}
  {mes === dezembro && oficialDezembro && <div className="info-note"><strong>Recebimento de dezembro confirmado · competência novembro</strong><p>Bruto {money(brutoDezembro)} · desconto Safra {money(-descontoDezembro)} · líquido na matrícula {money(brutoDezembro + descontoDezembro)}. Repasses apurados {money(resumo.repasses_sobre_recebidos)} · parte de Ricardo e Natália {money(brutoDezembro + descontoDezembro - resumo.repasses_sobre_recebidos)}.</p></div>}
  {!(mes === dezembro && oficialDezembro) && <div className="stats">
   <div className="stat"><div className="stat-label">Sua previsão</div><strong>{money(resumo.sua_previsao)}</strong><small>Carteira própria {money(resumo.base_propria)} + sua parte da equipe {money(resumo.parte_bauer_equipe)} · descontos {money(resumo.ajustes)}</small></div>
   <div className="stat"><div className="stat-label">Previsão dos consultores</div><strong>{money(resumo.repasses_previstos)}</strong><small>Separada da sua previsão</small></div>
   <div className="stat"><div className="stat-label">Total previsto na matrícula</div><strong>{money(resumo.bruto_matricula_previsto)}</strong><small>Bruto antes dos descontos: sua parte + consultores + descontos</small></div>
  </div>}
  <p>Entradas da equipe já confirmadas neste mês: {money(resumo.bruto_equipe_recebido)}. Parte dos consultores nessas entradas: {money(resumo.repasses_sobre_recebidos)}. Sua parte: {money(resumo.parte_bauer_recebida)}. Esses valores confirmados ficam fora da previsão.</p>
  <p>Contratos presentes na carteira e na equipe entram uma única vez. Atrasos e modalidades pendentes ficam fora da previsão; {resumo.excluidas} parcelas da equipe excluídas neste mês.</p>
  <details><summary>Comparar meses</summary><div className="table-scroll"><table><thead><tr><th>Recebimento</th><th>Sua previsão</th><th>Previsão dos consultores</th><th>Total previsto na matrícula</th><th>Equipe já recebida</th><th>Repasses a pagar após entrada confirmada</th></tr></thead><tbody>{meses.map(m=>{const r=resumirPrevisaoMensal(m,equipe.contratos,fluxo,lancamentosDaPrevisao,m===oficial.mes_recebimento ? oficial.desconto_total : 0);if(m===dezembro && oficialDezembro) return <tr key={m}><td>12/2026 · confirmado</td><td colSpan={3}>Líquido recebido na matrícula: {money(brutoDezembro + descontoDezembro)}</td><td>{money(r.bruto_equipe_recebido)}</td><td>{money(r.a_repassar)}</td></tr>;return <tr key={m}><td>{m.split("-").reverse().join("/")}</td><td>{money(r.sua_previsao)}</td><td>{money(r.repasses_previstos)}</td><td>{money(r.bruto_matricula_previsto)}</td><td>{money(r.bruto_equipe_recebido)}</td><td>{money(r.a_repassar)}</td></tr>;})}</tbody></table></div></details>
  <small>Base: parcelas registradas da carteira própria e calendário da equipe. Meses futuros com poucos registros da carteira própria apresentam previsão parcial. Recebimentos e repasses só ficam confirmados quando informados.</small>
 </section>;
}
