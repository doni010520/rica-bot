/**
 * Pedido do material da Masterclass (escala 5x2, 26/11/2026).
 *
 * Pedido da Maria (27/11): quem pedir o material do treinamento ou a
 * calculadora da escala 5x2 (o cliente chama de live, masterclass, aula...)
 * tem o contato enviado ao André ou à Raquel, UM POR VEZ.
 *
 * Fluxo sem IA: reconhece o pedido, escolhe o próximo da roda (quem não
 * recebeu o último pedido), manda o contato ao executivo e responde o lead com
 * texto fixo. A roda é guardada em rica_funil_eventos (evento
 * 'material_masterclass'), sem tabela nova.
 *
 * Quem já foi passado ao executivo e volta cobrando ("não recebi ainda o
 * material") NÃO cai na IA (ela inventava prazo): recebe resposta fixa e o
 * MESMO executivo é avisado de novo (no máximo 1 aviso por hora). Enquanto o
 * pedido está em aberto (7 dias) a régua de follow-up não cobra o lead.
 */
import type { Pool } from 'pg'
import { env } from '../lib/env.js'
import { sendWhatsApp } from '../uazapi/client.js'
import { whatsappLink } from '../uazapi/normalize-phone.js'
import { logger } from '../observability/logger.js'
import type { Executive } from '../routing/executives.config.js'
import { executivosDaMentoria, proximoDaRoda } from './divisao-mentoria.js'

function semAcento(s: string): string {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const PEDIDO = /\b(material|materiais|apostila|slides?|conteudo|gravacao|gravada|link da aula|planilha|calculadora|arquivo|pdf)\b/
const CONTEXTO = /\b(live|masterclass|master class|master|aula|treinamento|palestra|webinar|encontro|zoom|escala|5 ?x ?2|calculadora)\b/

// Cobrança = sinal de "não recebi / cadê". Só citar a planilha ou a calculadora
// NÃO é cobrança: em 30/11 a lead mandou o print da planilha (descrição da imagem
// cheia de "planilha") e a Rica avisou a Raquel de "cobrança" 1 min depois.
const COBRANCA = /\b(receb\w*|chegou|cade|enviaram|mandaram|enviou|mandou|aguardando|esperando)\b|ainda nao/
const MIDIA = /^\s*\[(imagem|audio|video|documento|figurinha|sticker)\]/

/** Lead que JÁ pediu está cobrando (não recebi / cadê)? Mídia descrita não conta. */
export function cobrouMaterial(texto: string): boolean {
  const t = semAcento(texto)
  if (MIDIA.test(t)) return false
  return COBRANCA.test(t)
}

/** O lead está pedindo o material da masterclass / a calculadora da escala? */
export function pediuMaterialDaMasterclass(texto: string): boolean {
  const t = semAcento(texto)
  if (/\bcalculadora\b/.test(t)) return true
  return PEDIDO.test(t) && CONTEXTO.test(t)
}

export function primeiroNomeValido(nome?: string | null): string {
  const p = (nome || '').trim().split(/\s+/)[0] ?? ''
  return /^[A-Za-zÀ-ÿ]{2,}$/.test(p) ? p : ''
}

export function respostaAoLead(nomeLead: string | null | undefined, exec: Executive): string {
  const nome = primeiroNomeValido(nomeLead)
  const execNome = exec.name.split(' ')[0] ?? exec.name
  return (
    `${nome ? `Oi, ${nome}!` : 'Oi!'} Que bom que você quer o material da masterclass. ` +
    `Já passei seu contato para ${execNome === 'Raquel' ? 'a' : 'o'} ${execNome}, da nossa equipe, ` +
    `que vai te chamar aqui no WhatsApp para te enviar. 😊`
  )
}

export function respostaCobranca(nomeLead: string | null | undefined, exec: { name: string }): string {
  const nome = primeiroNomeValido(nomeLead)
  const execNome = exec.name.split(' ')[0] ?? exec.name
  const art = execNome === 'Raquel' ? 'a' : 'o'
  return (
    `${nome ? `${nome}, ` : ''}já avisei ${art} ${execNome} de novo agora. ` +
    `${art === 'a' ? 'Ela' : 'Ele'} vai te chamar aqui no WhatsApp para te enviar o material da masterclass.`
  )
}

export function avisoCobrancaAoExecutivo(execNome: string, telefone: string, nomeLead: string | null | undefined, texto: string, desde: Date): string {
  const primeiro = execNome.split(' ')[0] ?? execNome
  const hora = desde.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  return [
    `⚠️ *CLIENTE COBRANDO O MATERIAL DA MASTERCLASS, ${primeiro.toUpperCase()}*`,
    '',
    `👤 ${nomeLead?.trim() || 'Lead'}`,
    `📱 ${telefone}`,
    `🕒 Pediu em ${hora} e ainda não recebeu.`,
    `💬 "${texto.trim().slice(0, 500)}"`,
    '',
    '*AÇÃO:* chamar o cliente e enviar o material / calculadora da escala 5x2.',
    `⚡ ${whatsappLink(telefone)}`,
    '',
    '🤖 _Rica - Assistente de Vendas_',
  ].join('\n')
}

/** Pedido de material em aberto (últimos 7 dias)? A régua de follow-up não cobra esse lead. */
export async function aguardandoMaterial(pool: Pool, telefone: string): Promise<boolean> {
  try {
    const r = await pool.query(
      `SELECT 1 FROM rica_funil_eventos
        WHERE organization_id = $1 AND phone = $2 AND evento = 'material_masterclass'
          AND created_at > NOW() - INTERVAL '7 days' LIMIT 1`,
      [env.ORG_ID, telefone.replace(/\D/g, '')],
    )
    return !!r.rowCount
  } catch {
    return false
  }
}

export function avisoAoExecutivo(exec: Executive, telefone: string, nomeLead: string | null | undefined, texto: string): string {
  const primeiro = exec.name.split(' ')[0] ?? exec.name
  return [
    `📚 *PEDIDO DO MATERIAL DA MASTERCLASS, ${primeiro.toUpperCase()}*`,
    '',
    `👤 ${nomeLead?.trim() || 'Lead'}`,
    `📱 ${telefone}`,
    `💬 "${texto.trim().slice(0, 500)}"`,
    '',
    '*AÇÃO:* chamar o cliente e enviar o material / calculadora da escala 5x2.',
    `⚡ ${whatsappLink(telefone)}`,
    '',
    '🤖 _Rica - Assistente de Vendas_',
  ].join('\n')
}

/**
 * Trata o pedido. true = tratado (a Rica já respondeu, não chamar a IA).
 * false = não é pedido nem cobrança do material. Nunca lança.
 */
export async function tratarPedidoDeMaterial(
  pool: Pool,
  telefone: string,
  nomeLead: string | null | undefined,
  texto: string,
  responder: (msg: string) => Promise<void>,
): Promise<boolean> {
  const tel = telefone.replace(/\D/g, '')
  try {
    const ja = await pool.query<{ email: string | null; executivo: string | null; created_at: Date }>(
      `SELECT dados->>'executivo_email' AS email, dados->>'executivo' AS executivo, created_at
         FROM rica_funil_eventos
        WHERE organization_id = $1 AND phone = $2 AND evento = 'material_masterclass'
          AND created_at > NOW() - INTERVAL '7 days'
        ORDER BY created_at ASC LIMIT 1`,
      [env.ORG_ID, tel],
    )
    const pedido = ja.rows[0]
    if (pedido) {
      // Já foi passado ao executivo: cobrança vira resposta fixa + novo aviso.
      if (!cobrouMaterial(texto)) return false
      const exec = executivosDaMentoria().find((x) => x.email === pedido.email)
      const execNome = exec?.name ?? pedido.executivo ?? 'André'
      const recente = await pool.query(
        `SELECT 1 FROM rica_funil_eventos
          WHERE organization_id = $1 AND phone = $2 AND evento = 'material_masterclass_cobranca'
            AND created_at > NOW() - INTERVAL '1 hour' LIMIT 1`,
        [env.ORG_ID, tel],
      )
      if (!recente.rowCount && exec) {
        await sendWhatsApp(exec.phoneFormatted, avisoCobrancaAoExecutivo(execNome, tel, nomeLead, texto, new Date(pedido.created_at)), { crmSender: null })
        await pool.query(
          `INSERT INTO rica_funil_eventos (organization_id, phone, campanha, evento, dados)
           VALUES ($1, $2, 'mentoria', 'material_masterclass_cobranca', $3)`,
          [env.ORG_ID, tel, JSON.stringify({ executivo_email: exec.email, executivo: exec.name, texto: texto.slice(0, 500) })],
        )
      }
      await responder(respostaCobranca(nomeLead, { name: execNome }))
      logger.info({ phone: tel.slice(-4), executivo: execNome }, 'Material da masterclass: lead cobrou, executivo reavisado')
      return true
    }

    if (!pediuMaterialDaMasterclass(texto)) return false

    const ultimo = await pool.query<{ email: string | null }>(
      `SELECT dados->>'executivo_email' AS email FROM rica_funil_eventos
        WHERE organization_id = $1 AND evento = 'material_masterclass'
        ORDER BY created_at DESC LIMIT 1`,
      [env.ORG_ID],
    )
    const exec = proximoDaRoda(ultimo.rows[0]?.email, executivosDaMentoria())

    await sendWhatsApp(exec.phoneFormatted, avisoAoExecutivo(exec, tel, nomeLead, texto), { crmSender: null })
    await pool.query(
      `INSERT INTO rica_funil_eventos (organization_id, phone, campanha, evento, dados)
       VALUES ($1, $2, 'mentoria', 'material_masterclass', $3)`,
      [env.ORG_ID, tel, JSON.stringify({ executivo_email: exec.email, executivo: exec.name, texto: texto.slice(0, 500) })],
    )
    await responder(respostaAoLead(nomeLead, exec))
    logger.info({ phone: tel.slice(-4), executivo: exec.name }, 'Material da masterclass: contato enviado ao executivo')
    return true
  } catch (err) {
    logger.warn({ err, phone: tel.slice(-4) }, 'material-masterclass falhou (segue para a Rica)')
    return false
  }
}
