import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Alert, Btn, MaskedInput } from './ui';
import { Modal } from './DataList';
import { Icon } from './icons';

/** Uma lista de contatos (WhatsApps ou e-mails) com "+" para adicionar e "×" para remover. */
function ListaContatos({ icone, titulo, descricao, adicionar, valores, onChange, renderInput }) {
  const listaRef = useRef(null);
  const focarUltimo = useRef(false);

  useEffect(() => {
    if (!focarUltimo.current) return;
    focarUltimo.current = false;
    const campos = listaRef.current?.querySelectorAll('input');
    campos?.[campos.length - 1]?.focus();
  }, [valores.length]);

  function trocar(indice, valor) {
    onChange(valores.map((atual, i) => (i === indice ? valor : atual)));
  }

  function remover(indice) {
    // Sempre fica pelo menos um campo para preencher.
    const resto = valores.filter((_, i) => i !== indice);
    onChange(resto.length ? resto : ['']);
  }

  return (
    <section className="avisos-manut-bloco">
      <header className="avisos-manut-head">
        <span className="avisos-manut-icone" aria-hidden="true"><Icon name={icone} size={20} /></span>
        <div>
          <h3>{titulo}</h3>
          <p>{descricao}</p>
        </div>
      </header>
      <ul className="avisos-manut-lista" ref={listaRef}>
        {valores.map((valor, i) => (
          // Campos controlados: o índice basta como chave.
          <li key={i}>
            {renderInput(valor, (novo) => trocar(i, novo), `${titulo} ${i + 1}`)}
            <button
              type="button"
              className="avisos-manut-remover"
              aria-label={`Remover ${titulo} ${i + 1}`}
              title="Remover"
              onClick={() => remover(i)}
              disabled={valores.length === 1 && !valor}
            >
              <Icon name="x" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="avisos-manut-add"
        onClick={() => { focarUltimo.current = true; onChange([...valores, '']); }}
      >
        <Icon name="plus" size={16} />
        {adicionar}
      </button>
    </section>
  );
}

const SQL_AVISOS = 'supabase/manutencao-avisos.sql';
const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function mensagemErroAvisos(err) {
  const msg = String(err?.message || err || '');
  if (/manutencao_avisos_config|schema cache|does not exist|42P01|PGRST20[45]/i.test(msg)) {
    return `Rode o arquivo ${SQL_AVISOS} no SQL Editor do Supabase e tente de novo.`;
  }
  return msg || 'Não foi possível concluir.';
}

/**
 * Quem recebe os avisos da manutenção preventiva e com quantos dias de antecedência.
 * Fica salvo em manutencao_avisos_config. O envio dos e-mails é feito todo dia pela
 * função supabase/functions/avisos-manutencao (WhatsApp ainda não é enviado).
 */
export function AvisosManutencaoModal({ open, condoId, onClose }) {
  const [whatsapps, setWhatsapps] = useState(['']);
  const [emails, setEmails] = useState(['']);
  const [dias, setDias] = useState('7');
  const [carregando, setCarregando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testando, setTestando] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');

  useEffect(() => {
    if (!open || !condoId) return undefined;
    let vivo = true;
    setError('');
    setOk('');
    setCarregando(true);
    supabase
      .from('manutencao_avisos_config')
      .select('emails, whatsapps, dias_antecedencia')
      .eq('condominio_id', condoId)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (!vivo) return;
        if (err) setError(mensagemErroAvisos(err));
        setEmails(data?.emails?.length ? data.emails : ['']);
        setWhatsapps(data?.whatsapps?.length ? data.whatsapps : ['']);
        setDias(String(data?.dias_antecedencia || 7));
        setCarregando(false);
      });
    return () => { vivo = false; };
  }, [open, condoId]);

  const preenchidos = (lista) => lista.map((v) => v.trim()).filter(Boolean);

  async function gravar() {
    const listaEmails = [...new Set(preenchidos(emails).map((e) => e.toLowerCase()))];
    const invalido = listaEmails.find((e) => !EMAIL_VALIDO.test(e));
    if (invalido) throw new Error(`E-mail inválido: ${invalido}`);
    const numeroDias = Number(dias);
    if (!Number.isInteger(numeroDias) || numeroDias < 1 || numeroDias > 90) {
      throw new Error('Informe de 1 a 90 dias de antecedência.');
    }
    const { data: sessao } = await supabase.auth.getUser();
    const { error: err } = await supabase.from('manutencao_avisos_config').upsert({
      condominio_id: condoId,
      emails: listaEmails,
      whatsapps: preenchidos(whatsapps),
      dias_antecedencia: numeroDias,
      ativo: true,
      atualizado_por: sessao?.user?.id || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'condominio_id' });
    if (err) throw err;
    return listaEmails;
  }

  async function salvar(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setOk('');
    try {
      await gravar();
      onClose?.();
    } catch (err) {
      setError(mensagemErroAvisos(err));
    } finally {
      setBusy(false);
    }
  }

  async function testar() {
    setTestando(true);
    setError('');
    setOk('');
    try {
      const lista = await gravar();
      if (!lista.length) throw new Error('Adicione pelo menos um e-mail para testar.');
      const { data, error: err } = await supabase.functions.invoke('avisos-manutencao', {
        body: { teste: true, condominio_id: condoId },
      });
      if (err) {
        let detalhe = '';
        try { detalhe = (await err.context?.json?.())?.erro || ''; } catch { /* sem corpo */ }
        if (!detalhe && /Failed to send|not found|404/i.test(String(err.message))) {
          detalhe = 'A função de envio ainda não foi publicada no Supabase (veja supabase/functions/avisos-manutencao/LEIA-ME.md).';
        }
        throw new Error(detalhe || err.message);
      }
      if (data?.falhas?.length) throw new Error(data.falhas.join(' '));
      setOk(`E-mail de teste enviado para ${(data?.enviados || lista).join(', ')}.`);
    } catch (err) {
      setError(mensagemErroAvisos(err));
    } finally {
      setTestando(false);
    }
  }

  return (
    <Modal
      open={open}
      title="Avisos da manutenção preventiva"
      className="avisos-manut-modal"
      onClose={onClose}
      footer={(
        <>
          <Btn variant="ghost" onClick={onClose} disabled={busy || testando}>Cancelar</Btn>
          <Btn type="submit" form="avisos-manut" icon="check" disabled={busy || testando || carregando}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Btn>
        </>
      )}
    >
      <form id="avisos-manut" className="avisos-manut" onSubmit={salvar}>
        <p className="avisos-manut-intro">
          Quando uma manutenção estiver chegando ou vencer, os e-mails abaixo recebem um aviso automático,
          uma vez por dia, com os itens próximos.
        </p>
        <Alert error={error} ok={ok} />
        {carregando ? <p className="avisos-manut-intro">Carregando…</p> : null}
        <ListaContatos
          icone="mail"
          titulo="E-mail"
          descricao="Um ou mais endereços. Ex.: o síndico e a administradora."
          adicionar="Adicionar e-mail"
          valores={emails}
          onChange={setEmails}
          renderInput={(valor, onChange, rotulo) => (
            <input type="email" value={valor} onChange={(e) => onChange(e.target.value)} placeholder="nome@exemplo.com" autoComplete="off" aria-label={rotulo} />
          )}
        />
        <section className="avisos-manut-bloco">
          <header className="avisos-manut-head">
            <span className="avisos-manut-icone" aria-hidden="true"><Icon name="calendar" size={20} /></span>
            <div>
              <h3>Antecedência</h3>
              <p>Quantos dias antes da data prevista o aviso é enviado. No dia e se atrasar, sai outro aviso.</p>
            </div>
          </header>
          <label className="avisos-manut-dias">
            <input type="number" min="1" max="90" step="1" value={dias} onChange={(e) => setDias(e.target.value)} aria-label="Dias de antecedência" />
            <span>dias antes</span>
          </label>
        </section>
        <ListaContatos
          icone="phone"
          titulo="WhatsApp"
          descricao="Um ou mais números com DDD. Ficam salvos; o envio por WhatsApp ainda não está ativo."
          adicionar="Adicionar WhatsApp"
          valores={whatsapps}
          onChange={setWhatsapps}
          renderInput={(valor, onChange, rotulo) => (
            <MaskedInput mask="telefone" type="tel" value={valor} onChange={onChange} placeholder="(00) 00000-0000" aria-label={rotulo} />
          )}
        />
        <section className="avisos-manut-bloco avisos-manut-teste">
          <p>Salva a lista e manda agora um e-mail de teste com as manutenções próximas.</p>
          <Btn variant="ghost" icon="send" onClick={testar} disabled={busy || testando || carregando}>
            {testando ? 'Enviando…' : 'Enviar e-mail de teste'}
          </Btn>
        </section>
      </form>
    </Modal>
  );
}
