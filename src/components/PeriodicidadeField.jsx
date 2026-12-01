import { useState } from 'react';
import { Field } from './ui';

const UNIDADES = {
  dia: ['dia', 'dias'],
  mes: ['mês', 'meses'],
  ano: ['ano', 'anos'],
};

const OPCOES = [
  { valor: 7, unidade: 'dia' },
  { valor: 15, unidade: 'dia' },
  { valor: 1, unidade: 'mes' },
  { valor: 2, unidade: 'mes' },
  { valor: 3, unidade: 'mes' },
  { valor: 6, unidade: 'mes' },
  { valor: 1, unidade: 'ano' },
  { valor: 2, unidade: 'ano' },
  { valor: 5, unidade: 'ano' },
];

const OUTRA = 'outra';

/** { valor: 7, unidade: 'dia' } → "7 dias". Sem periodicidade → "". */
export function rotuloPeriodicidade(p) {
  if (!p?.valor || !UNIDADES[p.unidade]) return '';
  return `${p.valor} ${UNIDADES[p.unidade][Number(p.valor) === 1 ? 0 : 1]}`;
}

/** Vazia (null) é válida; preenchida precisa de um número inteiro de 1 a 999. */
export function periodicidadeValida(p) {
  if (!p) return true;
  const n = Number(p.valor);
  return Number.isInteger(n) && n >= 1 && n <= 999 && Boolean(UNIDADES[p.unidade]);
}

/** "2026-01-31" + 1 mês → "2026-02-28" (não passa para o mês seguinte). */
export function proximaData(data, p) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(data || ''));
  if (!partes || !p || !periodicidadeValida(p)) return '';
  const [ano, mes, dia] = partes.slice(1).map(Number);
  const n = Number(p.valor);
  if (p.unidade === 'dia') return new Date(Date.UTC(ano, mes - 1, dia + n)).toISOString().slice(0, 10);
  const meses = mes - 1 + (p.unidade === 'ano' ? n * 12 : n);
  const ultimoDia = new Date(Date.UTC(ano, meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, meses, Math.min(dia, ultimoDia))).toISOString().slice(0, 10);
}

const codigo = (p) => (p ? `${p.valor}-${p.unidade}` : '');

/** Escolha da periodicidade: opções prontas ou "Outra" (número + dias/meses/anos). */
export function PeriodicidadeField({ label = 'Periodicidade', value, onChange, vazio = 'Sem periodicidade' }) {
  const pronta = OPCOES.some((o) => codigo(o) === codigo(value));
  const [outra, setOutra] = useState(Boolean(value) && !pronta);

  function escolher(escolha) {
    if (escolha === OUTRA) {
      setOutra(true);
      onChange({ valor: value?.valor || '', unidade: value?.unidade || 'dia' });
      return;
    }
    setOutra(false);
    onChange(OPCOES.find((o) => codigo(o) === escolha) || null);
  }

  return (
    <div className="periodicidade">
      <Field label={label}>
        <select value={outra ? OUTRA : codigo(value)} onChange={(e) => escolher(e.target.value)}>
          <option value="">{vazio}</option>
          {OPCOES.map((o) => <option key={codigo(o)} value={codigo(o)}>{rotuloPeriodicidade(o)}</option>)}
          <option value={OUTRA}>Outra…</option>
        </select>
      </Field>
      {outra ? (
        <div className="periodicidade-outra">
          <Field label="A cada">
            <input
              type="number"
              min="1"
              max="999"
              step="1"
              value={value?.valor ?? ''}
              onChange={(e) => onChange({ valor: e.target.value, unidade: value?.unidade || 'dia' })}
              placeholder="Ex.: 45"
            />
          </Field>
          <Field label="Unidade">
            <select
              value={value?.unidade || 'dia'}
              onChange={(e) => onChange({ valor: value?.valor ?? '', unidade: e.target.value })}
            >
              <option value="dia">Dias</option>
              <option value="mes">Meses</option>
              <option value="ano">Anos</option>
            </select>
          </Field>
        </div>
      ) : null}
    </div>
  );
}
