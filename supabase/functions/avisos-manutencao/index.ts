// Avisos da manutenção preventiva por e-mail (Supabase Edge Function).
//
// Dois jeitos de chamar:
//  1. Agendado (todo dia, pelo pg_cron): cabeçalho "x-cron-secret" igual ao segredo AVISOS_CRON_SECRET.
//     Para cada condomínio com e-mails salvos, envia um e-mail listando os subsistemas que:
//       - vencem dentro dos "dias de antecedência" configurados  → aviso de antecedência;
//       - vencem hoje ou já estão atrasados                       → aviso de vencimento.
//     Cada aviso sai uma vez só (fica registrado em manutencao_avisos_enviados).
//  2. Teste (botão "Enviar e-mail de teste" na tela): corpo { teste: true, condominio_id }, com o login
//     do usuário. Só quem pode registrar manutenção naquele condomínio consegue. Não registra nada.
//
// Segredos necessários (supabase secrets set ...):
//   RESEND_API_KEY      chave da conta Resend (https://resend.com)
//   AVISOS_REMETENTE    ex.: "CCA Avisos <avisos@seudominio.com.br>" (domínio verificado na Resend)
//   AVISOS_CRON_SECRET  um texto aleatório; o mesmo vai no agendamento (manutencao-avisos-agendamento.sql)
// SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já existem nas funções do Supabase.

import { createClient } from 'jsr:@supabase/supabase-js@2';

type Vencimento = {
  condominio_id: string;
  condominio_nome: string;
  sistema: string;
  subsistema: string;
  periodicidade_valor: number;
  periodicidade_unidade: 'dia' | 'mes' | 'ano';
  ultima_execucao: string;
  proxima_execucao: string;
  dias_restantes: number;
};

type Config = {
  condominio_id: string;
  emails: string[];
  dias_antecedencia: number;
  ativo: boolean;
};

type Tipo = 'antecedencia' | 'vencimento';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function env(nome: string) {
  const valor = Deno.env.get(nome);
  if (!valor) throw new Error(`Falta configurar o segredo ${nome} na função.`);
  return valor;
}

function escapar(texto: unknown) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dataBR(iso: string) {
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return a && m && d ? `${d}/${m}/${a}` : iso;
}

function periodicidade(v: Vencimento) {
  const nomes = { dia: ['dia', 'dias'], mes: ['mês', 'meses'], ano: ['ano', 'anos'] } as const;
  const [um, varios] = nomes[v.periodicidade_unidade] || ['', ''];
  return `A cada ${v.periodicidade_valor} ${v.periodicidade_valor === 1 ? um : varios}`;
}

function situacao(v: Vencimento) {
  if (v.dias_restantes < 0) {
    const n = Math.abs(v.dias_restantes);
    return { texto: `Atrasada há ${n} ${n === 1 ? 'dia' : 'dias'}`, cor: '#b42318' };
  }
  if (v.dias_restantes === 0) return { texto: 'Vence hoje', cor: '#b54708' };
  return {
    texto: `Faltam ${v.dias_restantes} ${v.dias_restantes === 1 ? 'dia' : 'dias'}`,
    cor: '#1d5c4f',
  };
}

function tipoDo(v: Vencimento, dias: number): Tipo | null {
  if (v.dias_restantes <= 0) return 'vencimento';
  if (v.dias_restantes <= dias) return 'antecedencia';
  return null;
}

function montarEmail(condominio: string, itens: Vencimento[], teste: boolean) {
  const atrasados = itens.filter((v) => v.dias_restantes <= 0).length;
  const assunto = `${teste ? '[Teste] ' : ''}Manutenção preventiva – ${condominio}: ${itens.length} ${itens.length === 1 ? 'item' : 'itens'}${atrasados ? ` (${atrasados} vencido${atrasados === 1 ? '' : 's'})` : ' chegando'}`;
  const linhas = itens.map((v) => {
    const s = situacao(v);
    return `<tr>
      <td style="padding:10px 12px;border-bottom:1px solid #e4d8c8"><strong>${escapar(v.sistema)}</strong><br><span style="color:#6d6458">${escapar(v.subsistema)}</span></td>
      <td style="padding:10px 12px;border-bottom:1px solid #e4d8c8">${dataBR(v.proxima_execucao)}<br><span style="color:${s.cor};font-weight:700">${s.texto}</span></td>
      <td style="padding:10px 12px;border-bottom:1px solid #e4d8c8;color:#6d6458">Última: ${dataBR(v.ultima_execucao)}<br>${periodicidade(v)}</td>
    </tr>`;
  }).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f3eee6;font-family:Segoe UI,Arial,sans-serif;color:#1d1915">
  <div style="max-width:640px;margin:0 auto;padding:24px">
    <div style="background:#fffcf7;border:1px solid #e4d8c8;border-radius:16px;overflow:hidden">
      <div style="background:#173d68;color:#fff;padding:18px 22px">
        <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.8">Manutenção preventiva das áreas comuns</div>
        <div style="font-size:22px;margin-top:4px">${escapar(condominio)}</div>
      </div>
      <div style="padding:18px 22px">
        ${teste ? '<p style="background:#fff4dc;border:1px solid #e6cf8f;border-radius:10px;padding:10px 12px;margin:0 0 14px">Este é um e-mail de <strong>teste</strong>. Os avisos de verdade chegam automaticamente quando a data se aproxima.</p>' : ''}
        <p style="margin:0 0 14px">${itens.length ? 'Estas manutenções estão próximas ou vencidas:' : 'Nenhuma manutenção está próxima ou vencida agora.'}</p>
        ${itens.length ? `<table style="width:100%;border-collapse:collapse;font-size:14px">
          <thead><tr style="text-align:left;color:#6d6458;font-size:12px;text-transform:uppercase;letter-spacing:.04em">
            <th style="padding:8px 12px">Sistema / subsistema</th><th style="padding:8px 12px">Data prevista</th><th style="padding:8px 12px">Histórico</th>
          </tr></thead><tbody>${linhas}</tbody></table>` : ''}
        <p style="margin:18px 0 0;color:#6d6458;font-size:13px">Registre a execução na plataforma CCA, na tela de Manutenção preventiva, para atualizar a próxima data.</p>
      </div>
    </div>
    <p style="color:#6d6458;font-size:12px;text-align:center;margin-top:14px">Você recebe este aviso porque seu e-mail está na lista de avisos da manutenção preventiva deste condomínio.</p>
  </div></body></html>`;
  return { assunto, html };
}

async function enviarEmail(para: string, assunto: string, html: string) {
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env('RESEND_API_KEY')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: env('AVISOS_REMETENTE'), to: [para], subject: assunto, html }),
  });
  if (!resp.ok) {
    const corpo = await resp.text();
    throw new Error(`Resend recusou o envio para ${para}: ${resp.status} ${corpo.slice(0, 300)}`);
  }
}

/** Envia para cada destinatário separado (ninguém vê o e-mail dos outros). */
async function enviarParaTodos(emails: string[], assunto: string, html: string) {
  const enviados: string[] = [];
  const falhas: string[] = [];
  for (const email of emails) {
    try {
      await enviarEmail(email, assunto, html);
      enviados.push(email);
    } catch (err) {
      falhas.push(String((err as Error).message || err));
    }
  }
  return { enviados, falhas };
}

function limparEmails(lista: string[] | null) {
  return [...new Set((lista || []).map((e) => String(e).trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ erro: 'Use POST.' }, 405);

  try {
    const url = env('SUPABASE_URL');
    const admin = createClient(url, env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
    const corpo = await req.json().catch(() => ({}));

    // ---------- Teste pelo botão da tela ----------
    if (corpo?.teste) {
      const condominioId = String(corpo.condominio_id || '');
      if (!condominioId) return json({ erro: 'Informe o condomínio.' }, 400);
      const usuario = createClient(url, env('SUPABASE_ANON_KEY'), {
        auth: { persistSession: false },
        global: { headers: { Authorization: req.headers.get('Authorization') || '' } },
      });
      const { data: pode, error: errPode } = await usuario.rpc('pode_registrar_manutencao', { cid: condominioId });
      if (errPode || !pode) return json({ erro: 'Sem permissão para este condomínio.' }, 403);

      const { data: cfg } = await admin
        .from('manutencao_avisos_config')
        .select('condominio_id, emails, dias_antecedencia, ativo')
        .eq('condominio_id', condominioId)
        .maybeSingle();
      const emails = limparEmails((cfg as Config | null)?.emails || []);
      if (!emails.length) return json({ erro: 'Salve pelo menos um e-mail antes de testar.' }, 400);

      const { data: venc, error: errVenc } = await admin.rpc('manutencao_vencimentos', { p_condominio_id: condominioId });
      if (errVenc) throw errVenc;
      const dias = (cfg as Config).dias_antecedencia || 7;
      const itens = ((venc || []) as Vencimento[]).filter((v) => tipoDo(v, dias));
      const { data: condo } = await admin.from('condominios').select('nome').eq('id', condominioId).maybeSingle();
      const nome = (condo as { nome?: string } | null)?.nome || 'Condomínio';
      const { assunto, html } = montarEmail(nome, itens, true);
      const resultado = await enviarParaTodos(emails, assunto, html);
      return json({ teste: true, itens: itens.length, ...resultado });
    }

    // ---------- Execução agendada ----------
    if (req.headers.get('x-cron-secret') !== env('AVISOS_CRON_SECRET')) {
      return json({ erro: 'Não autorizado.' }, 401);
    }

    const { data: configs, error: errCfg } = await admin
      .from('manutencao_avisos_config')
      .select('condominio_id, emails, dias_antecedencia, ativo')
      .eq('ativo', true);
    if (errCfg) throw errCfg;

    const resumo: Record<string, unknown>[] = [];
    for (const cfg of (configs || []) as Config[]) {
      const emails = limparEmails(cfg.emails);
      if (!emails.length) continue;

      const { data: venc, error: errVenc } = await admin.rpc('manutencao_vencimentos', { p_condominio_id: cfg.condominio_id });
      if (errVenc) {
        resumo.push({ condominio_id: cfg.condominio_id, erro: errVenc.message });
        continue;
      }
      const candidatos = ((venc || []) as Vencimento[])
        .map((v) => ({ v, tipo: tipoDo(v, cfg.dias_antecedencia) }))
        .filter((x): x is { v: Vencimento; tipo: Tipo } => Boolean(x.tipo));
      if (!candidatos.length) continue;

      // Tira o que já foi avisado para a mesma data prevista.
      const { data: jaEnviados } = await admin
        .from('manutencao_avisos_enviados')
        .select('sistema, subsistema, data_prevista, tipo')
        .eq('condominio_id', cfg.condominio_id)
        .in('data_prevista', [...new Set(candidatos.map((x) => x.v.proxima_execucao))]);
      const chave = (s: string, sub: string, d: string, t: string) => `${s.toLowerCase()}|${sub.toLowerCase()}|${d}|${t}`;
      const enviadosSet = new Set((jaEnviados || []).map((r: Record<string, string>) => chave(r.sistema, r.subsistema, r.data_prevista, r.tipo)));
      const novos = candidatos.filter((x) => !enviadosSet.has(chave(x.v.sistema, x.v.subsistema, x.v.proxima_execucao, x.tipo)));
      if (!novos.length) continue;

      const nome = novos[0].v.condominio_nome || 'Condomínio';
      const { assunto, html } = montarEmail(nome, novos.map((x) => x.v), false);
      const resultado = await enviarParaTodos(emails, assunto, html);

      if (resultado.enviados.length) {
        const { error: errLog } = await admin.from('manutencao_avisos_enviados').upsert(
          novos.map((x) => ({
            condominio_id: cfg.condominio_id,
            sistema: x.v.sistema,
            subsistema: x.v.subsistema,
            data_prevista: x.v.proxima_execucao,
            tipo: x.tipo,
            destinatarios: resultado.enviados,
          })),
          { onConflict: 'condominio_id,sistema,subsistema,data_prevista,tipo', ignoreDuplicates: true },
        );
        if (errLog) resultado.falhas.push(`Registro do envio: ${errLog.message}`);
      }
      resumo.push({ condominio_id: cfg.condominio_id, itens: novos.length, ...resultado });
    }

    return json({ ok: true, condominios: resumo });
  } catch (err) {
    return json({ erro: String((err as Error).message || err) }, 500);
  }
});
