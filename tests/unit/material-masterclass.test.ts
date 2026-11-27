/**
 * Pedido do material da masterclass (Maria, 27/11/2026): contato vai ao André
 * ou à Raquel, um por vez.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const sendWhatsApp = vi.fn(async () => {})
vi.mock('../../src/uazapi/client.js', () => ({ sendWhatsApp: (...a: unknown[]) => sendWhatsApp(...a) }))
vi.mock('../../src/funil/divisao-mentoria.js', async () => {
  const andre = { name: 'André Augusto', email: 'andre@x', phone: '11', phoneFormatted: '5511' }
  const raquel = { name: 'Raquel', email: 'raquel@x', phone: '21', phoneFormatted: '5521' }
  return {
    executivosDaMentoria: () => [andre, raquel],
    proximoDaRoda: (ultimo: string | null | undefined, lista: typeof andre[]) =>
      lista[(lista.findIndex((x) => x.email === ultimo) + 1) % lista.length],
  }
})

const { pediuMaterialDaMasterclass, tratarPedidoDeMaterial, respostaAoLead } = await import('../../src/funil/material-masterclass.js')

describe('reconhece o pedido do material', () => {
  it.each([
    'Oi, pode me mandar o material da live?',
    'quero a calculadora',
    'Boa noite! Gostaria do material da masterclass',
    'tem a gravação da aula de ontem?',
    'manda o material do treinamento da escala 5x2 por favor',
    'Vocês vão mandar os slides da aula?',
  ])('sim: %s', (t) => expect(pediuMaterialDaMasterclass(t)).toBe(true))

  it.each([
    'quero saber mais sobre a mentoria padaria lucrativa',
    'qual o valor?',
    'tenho uma padaria pequena e quero melhorar a escala',
    'me manda o material',
  ])('não: %s', (t) => expect(pediuMaterialDaMasterclass(t)).toBe(false))
})

describe('envia o contato na roda', () => {
  let ultimo: string | null
  let jaPediu: boolean
  const inserts: unknown[][] = []
  const pool = {
    query: vi.fn(async (sql: string, vals: unknown[]) => {
      if (/SELECT 1 FROM rica_funil_eventos/.test(sql)) return { rowCount: jaPediu ? 1 : 0, rows: [] }
      if (/executivo_email' AS email/.test(sql)) return { rowCount: 1, rows: ultimo ? [{ email: ultimo }] : [] }
      inserts.push(vals)
      return { rowCount: 1, rows: [] }
    }),
  }
  beforeEach(() => { ultimo = null; jaPediu = false; inserts.length = 0; sendWhatsApp.mockClear() })

  it('alterna André → Raquel e responde o lead', async () => {
    const respostas: string[] = []
    ultimo = 'andre@x'
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ok = await tratarPedidoDeMaterial(pool as any, '5571999998888', 'Joana Silva', 'quero a calculadora', async (m) => { respostas.push(m) })
    expect(ok).toBe(true)
    expect(sendWhatsApp).toHaveBeenCalledWith('5521', expect.stringContaining('5571999998888'), { crmSender: null })
    expect(respostas[0]).toContain('Joana')
    expect(respostas[0]).toContain('a Raquel')
    expect(JSON.stringify(inserts)).toContain('raquel@x')
  })

  it('quem já pediu não é reenviado (segue para a Rica)', async () => {
    jaPediu = true
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ok = await tratarPedidoDeMaterial(pool as any, '5571999998888', 'Joana', 'quero a calculadora', async () => {})
    expect(ok).toBe(false)
    expect(sendWhatsApp).not.toHaveBeenCalled()
  })

  it('texto pro lead com André usa "o"', () => {
    expect(respostaAoLead('123', { name: 'André Augusto', email: '', phone: '', phoneFormatted: '' })).toMatch(/^Oi! .*para o André/)
  })
})
