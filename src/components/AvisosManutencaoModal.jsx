import { useEffect, useRef, useState } from 'react';
import { Btn, MaskedInput } from './ui';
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

/**
 * Quem recebe os avisos das execuções da manutenção preventiva.
 * TELA MOCK: não grava no banco e não envia nada. Os contatos ficam só na memória
 * da página (`contatos`/`onSalvar`) e somem ao recarregar.
 */
export function AvisosManutencaoModal({ open, contatos, onClose, onSalvar }) {
  const [whatsapps, setWhatsapps] = useState(['']);
  const [emails, setEmails] = useState(['']);

  useEffect(() => {
    if (!open) return;
    setWhatsapps(contatos.whatsapps.length ? contatos.whatsapps : ['']);
    setEmails(contatos.emails.length ? contatos.emails : ['']);
  }, [open]);

  function salvar(e) {
    e.preventDefault();
    const preenchidos = (lista) => lista.map((v) => v.trim()).filter(Boolean);
    onSalvar({ whatsapps: preenchidos(whatsapps), emails: preenchidos(emails) });
  }

  return (
    <Modal
      open={open}
      title="Avisos da manutenção preventiva"
      className="avisos-manut-modal"
      onClose={onClose}
      footer={(
        <>
          <Btn variant="ghost" onClick={onClose}>Cancelar</Btn>
          <Btn type="submit" form="avisos-manut" icon="check">Salvar</Btn>
        </>
      )}
    >
      <form id="avisos-manut" className="avisos-manut" onSubmit={salvar}>
        <p className="avisos-manut-intro">
          Informe quem deve receber os avisos das execuções da manutenção preventiva.
        </p>
        <ListaContatos
          icone="phone"
          titulo="WhatsApp"
          descricao="Um ou mais números com DDD."
          adicionar="Adicionar WhatsApp"
          valores={whatsapps}
          onChange={setWhatsapps}
          renderInput={(valor, onChange, rotulo) => (
            <MaskedInput mask="telefone" type="tel" value={valor} onChange={onChange} placeholder="(00) 00000-0000" aria-label={rotulo} />
          )}
        />
        <ListaContatos
          icone="mail"
          titulo="E-mail"
          descricao="Um ou mais endereços de e-mail."
          adicionar="Adicionar e-mail"
          valores={emails}
          onChange={setEmails}
          renderInput={(valor, onChange, rotulo) => (
            <input type="email" value={valor} onChange={(e) => onChange(e.target.value)} placeholder="nome@exemplo.com" autoComplete="off" aria-label={rotulo} />
          )}
        />
      </form>
    </Modal>
  );
}
