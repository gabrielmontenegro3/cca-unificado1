import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { ehCargoAdministracao, PERIODICIDADE } from '../lib/permissions';
import { SUBSISTEMAS } from '../lib/especificidade';
import { publicOrSignedUrl, uploadArquivo } from '../lib/api';
import { addPeriod, hojeISO } from '../lib/format';
import {
  carregarSistemasManutencao,
  chavePeriodicidade,
  criarItemManutencao,
  mensagemSqlManutencao,
  salvarPeriodicidade,
} from '../lib/manutencaoExecucoes';
import { useArrastarOrdenar } from '../lib/useArrastarOrdenar';
import { Alert, Btn, Field, Page } from '../components/ui';
import { PeriodicidadeField, periodicidadeValida, rotuloPeriodicidade } from '../components/PeriodicidadeField';
import { AvisosManutencaoModal } from '../components/AvisosManutencaoModal';
import { EditTelaButton, useEditTela } from '../components/EditTela';
import { Icon } from '../components/icons';
import { ArquivoPreviewCard, formatarTamanho } from '../components/ArquivoPreview';

const CRIAR_SISTEMA = '__criar__';
const CRIAR_SUBSISTEMA = '__criar__';
const hoje = () => hojeISO();
// Data de hoje para exibição (dd/mm/aaaa), no fuso do aparelho.
const hojeLocal = () => new Date().toLocaleDateString('pt-BR');

const mensagemSql = mensagemSqlManutencao;

export function podeRegistrar(cargoTipo, isGestaoTecnica) {
  return isGestaoTecnica
    || ehCargoAdministracao(cargoTipo)
    || String(cargoTipo || '') === 'administrador';
}

async function comUrl(arquivo) {
  if (!arquivo?.storage_path) return { ...arquivo, url: '' };
  const { data } = await publicOrSignedUrl(arquivo.storage_path);
  return { ...arquivo, url: data?.signedUrl || '' };
}

function moverItem(lista, de, para) {
  if (de === para || de < 0 || para < 0 || de >= lista.length || para >= lista.length) return lista;
  const nova = lista.slice();
  const [item] = nova.splice(de, 1);
  nova.splice(para, 0, item);
  return nova;
}

function DocumentosManutencao({ condoId, userId, podeAnexar, reordenar }) {
  const [docs, setDocs] = useState([]);
  const [file, setFile] = useState(null);
  const [fileKey, setFileKey] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState('');
  async function load() {
    if (!condoId) return;
    const { data, error: err } = await supabase
      .from('manutencao_documentos')
      .select('id, ordem, arquivos(id, nome_original, storage_path, mime_type, tipo, tamanho_bytes)')
      .eq('condominio_id', condoId)
      .order('ordem');
    if (err) {
      setError(mensagemSql(err));
      setDocs([]);
      return;
    }
    const lista = await Promise.all((data || []).map(async (row) => {
      const arquivo = Array.isArray(row.arquivos) ? row.arquivos[0] : row.arquivos;
      if (!arquivo) return null;
      const comImagem = await comUrl(arquivo);
      return { vinculoId: row.id, ...comImagem };
    }));
    setDocs(lista.filter(Boolean));
    setError('');
  }

  useEffect(() => { load(); }, [condoId]);

  async function anexar(e) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const arquivo = await uploadArquivo({
        condominioId: condoId,
        userId,
        file,
        folder: 'manutencao-documentos',
      });
      const { error: err } = await supabase.from('manutencao_documentos').insert({
        condominio_id: condoId,
        arquivo_id: arquivo.id,
        ordem: docs.length,
      });
      if (err) throw err;
      setFile(null);
      setFileKey((value) => value + 1);
      await load();
    } catch (err) {
      setError(mensagemSql(err));
    } finally {
      setBusy(false);
    }
  }

  async function remover(doc) {
    if (!doc?.vinculoId) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.from('manutencao_documentos').delete().eq('id', doc.vinculoId);
    setBusy(false);
    if (err) {
      setError(mensagemSql(err));
      return;
    }
    load();
  }

  async function salvarOrdem(lista, anterior) {
    const mudaram = lista
      .map((doc, ordem) => ({ doc, ordem }))
      .filter(({ doc, ordem }) => anterior[ordem] !== doc.vinculoId);
    if (!mudaram.length) return;
    setBusy(true);
    setError('');
    setOk('');
    try {
      const resultados = await Promise.all(mudaram.map(({ doc, ordem }) => supabase
        .from('manutencao_documentos')
        .update({ ordem })
        .eq('id', doc.vinculoId)));
      const falha = resultados.find((res) => res.error);
      if (falha) throw falha.error;
      setOk('Ordem dos documentos salva.');
    } catch (err) {
      setError(mensagemSql(err));
      await load();
    } finally {
      setBusy(false);
    }
  }

  // Arrastar e soltar seguro (sem duplicar), com a mesma animação das outras telas.
  const { arrastandoId, propsItem } = useArrastarOrdenar({
    itens: docs,
    setItens: setDocs,
    getId: (doc) => doc.vinculoId,
    ativo: reordenar && !busy,
    onSoltar: (lista, idsAntes) => salvarOrdem(lista, idsAntes),
  });

  return (
    <section className="manut-docs">
      <div className="manut-docs-head">
        <h2>Documentos</h2>
        {podeAnexar ? (
          <form className="manut-docs-form" onSubmit={anexar}>
            <input
              key={fileKey}
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
            <Btn type="submit" icon="paperclip" disabled={busy || !file}>
              {busy ? 'Anexando…' : 'Anexar'}
            </Btn>
          </form>
        ) : null}
      </div>
      <Alert error={error} ok={ok} />
      {reordenar && docs.length > 1 ? (
        <p className="hint docs-order-hint manut-docs-dica">Segure um documento e solte na posição da ordem.</p>
      ) : null}
      {docs.length ? (
        <ul className="manut-docs-grid">
          {docs.map((doc) => (
            <li
              key={doc.vinculoId}
              className={[
                reordenar && docs.length > 1 ? 'is-sortable' : '',
                arrastandoId === doc.vinculoId ? 'is-placeholder' : '',
              ].filter(Boolean).join(' ')}
              {...propsItem(doc)}
            >
              <ArquivoPreviewCard
                arquivo={doc}
                url={doc.url}
                compact
                actions={podeAnexar ? (
                  <button
                    type="button"
                    className="arquivo-preview-btn arquivo-preview-btn--ghost"
                    disabled={busy}
                    onClick={() => remover(doc)}
                    aria-label={`Remover ${doc.nome_original || 'documento'}`}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                ) : null}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint manut-docs-vazio">Nenhum documento anexado.</p>
      )}
    </section>
  );
}

function mesmoNome(a, b) {
  return String(a || '').trim().toLocaleLowerCase('pt-BR') === String(b || '').trim().toLocaleLowerCase('pt-BR');
}

const ERRO_PERIODICIDADE = 'Informe a periodicidade com um número inteiro de 1 a 999.';

/** Enter dentro destes blocos confirma o bloco, e não o formulário da execução. */
function aoEnter(acao) {
  return (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    acao();
  };
}

function NovoNome({ label, placeholder, vazio, onAdicionar, onCancelar }) {
  const [nome, setNome] = useState('');
  const [periodicidade, setPeriodicidade] = useState(null);
  const [busy, setBusy] = useState(false);

  async function adicionar() {
    if (busy) return;
    setBusy(true);
    try {
      await onAdicionar(nome, periodicidade);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="manut-novo-sub" onKeyDown={aoEnter(adicionar)}>
      <div className="manut-novo-sub-campos">
        <Field label={label}>
          <input value={nome} autoFocus onChange={(e) => setNome(e.target.value)} placeholder={placeholder} />
        </Field>
        <PeriodicidadeField value={periodicidade} onChange={setPeriodicidade} vazio={vazio} />
      </div>
      <div className="manut-novo-sub-acoes">
        <Btn type="button" icon="plus" onClick={adicionar} disabled={busy}>{busy ? 'Salvando…' : 'Adicionar e selecionar'}</Btn>
        <Btn type="button" variant="ghost" onClick={onCancelar} disabled={busy}>Cancelar</Btn>
      </div>
    </div>
  );
}

/** Periodicidade do sistema/subsistema escolhido, com "Alterar". */
function LinhaPeriodicidade({ atual, herdada = null, vazio, onSalvar }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState('');

  async function salvar() {
    if (busy) return;
    if (!periodicidadeValida(valor)) {
      setErro(ERRO_PERIODICIDADE);
      return;
    }
    setBusy(true);
    setErro('');
    try {
      await onSalvar(valor);
      setEditando(false);
    } catch (err) {
      setErro(mensagemSql(err));
    } finally {
      setBusy(false);
    }
  }

  if (!editando) {
    const texto = atual
      ? rotuloPeriodicidade(atual)
      : herdada ? `${rotuloPeriodicidade(herdada)} (a do sistema)` : 'não definida';
    return (
      <p className="manut-periodicidade">
        <Icon name="calendar" size={15} />
        <span>Periodicidade: <strong>{texto}</strong></span>
        <button type="button" onClick={() => { setValor(atual); setErro(''); setEditando(true); }}>
          {atual ? 'Alterar' : 'Definir'}
        </button>
      </p>
    );
  }
  return (
    <div className="manut-novo-sub" onKeyDown={aoEnter(salvar)}>
      <Alert error={erro} />
      <PeriodicidadeField value={valor} onChange={setValor} vazio={vazio} />
      <div className="manut-novo-sub-acoes">
        <Btn type="button" icon="check" onClick={salvar} disabled={busy}>{busy ? 'Salvando…' : 'Salvar periodicidade'}</Btn>
        <Btn type="button" variant="ghost" onClick={() => setEditando(false)} disabled={busy}>Cancelar</Btn>
      </div>
    </div>
  );
}

function RegistrarExecucao({
  condoId, userId, sistemas, subsistemasDe, periodicidadeDe, onCriar, onPeriodicidade, onRegistrado,
}) {
  const [form, setForm] = useState({ sistema: '', subsistema: '', descricao: '' });
  // Qual lista está em modo "criar novo": 'sistema', 'subsistema' ou ''.
  const [criando, setCriando] = useState('');
  const [anexos, setAnexos] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const fileRef = useRef(null);
  const subsistemas = form.sistema ? subsistemasDe(form.sistema) : [];
  // Subsistema sem periodicidade própria segue a do sistema.
  const periodicidadeSistema = form.sistema ? periodicidadeDe(form.sistema) : null;
  const vazioSub = periodicidadeSistema
    ? `Igual à do sistema (${rotuloPeriodicidade(periodicidadeSistema)})`
    : 'Sem periodicidade';

  function escolherSistema(value) {
    setOk('');
    setError('');
    if (value === CRIAR_SISTEMA) {
      setCriando('sistema');
      return;
    }
    setCriando('');
    setForm({ ...form, sistema: value, subsistema: '' });
  }

  function escolherSubsistema(value) {
    setOk('');
    setError('');
    if (value === CRIAR_SUBSISTEMA) {
      setCriando('subsistema');
      return;
    }
    setCriando('');
    setForm({ ...form, subsistema: value });
  }

  /** Cria (ou reaproveita, se o nome já existe) e grava a periodicidade escolhida. */
  async function adicionar(texto, periodicidade, ehSub) {
    const nome = String(texto || '').trim();
    setOk('');
    if (!nome) {
      setError(ehSub ? 'Digite o nome do novo subsistema.' : 'Digite o nome do novo sistema construtivo.');
      return;
    }
    if (!periodicidadeValida(periodicidade)) {
      setError(ERRO_PERIODICIDADE);
      return;
    }
    setError('');
    const existente = (ehSub ? subsistemas : sistemas).find((item) => mesmoNome(item, nome));
    const valor = existente || nome;
    const alvo = ehSub ? { sistema: form.sistema, subsistema: valor } : { sistema: valor };
    try {
      if (!existente) await onCriar(alvo);
    } catch (err) {
      setError(mensagemSql(err));
      return;
    }
    setForm((atual) => (ehSub ? { ...atual, subsistema: valor } : { ...atual, sistema: valor, subsistema: '' }));
    setCriando('');
    if (!periodicidade) return;
    try {
      await onPeriodicidade(alvo, periodicidade);
    } catch (err) {
      // O item já foi criado e selecionado; só a periodicidade não foi salva.
      setError(mensagemSql(err));
    }
  }

  function adicionarArquivos(lista) {
    const novos = [...(lista || [])];
    if (!novos.length) return;
    setAnexos((atual) => [...atual, ...novos]);
    if (fileRef.current) fileRef.current.value = '';
  }

  async function registrar(e) {
    e.preventDefault();
    setOk('');
    if (criando) {
      setError(`Termine de criar o ${criando === 'sistema' ? 'sistema construtivo' : 'subsistema'} (Adicionar e selecionar) ou cancele.`);
      return;
    }
    if (!form.sistema) {
      setError('Selecione primeiro o sistema construtivo.');
      return;
    }
    if (!form.subsistema) {
      setError('Selecione o subsistema da execução.');
      return;
    }
    if (!form.descricao.trim()) {
      setError('Descreva o que foi feito.');
      return;
    }
    setBusy(true);
    setError('');
    const enviados = [];
    try {
      for (const file of anexos) {
        const arquivo = await uploadArquivo({ condominioId: condoId, userId, file, folder: 'manutencao-execucoes' });
        enviados.push(arquivo.id);
      }
      const params = {
        p_condominio_id: condoId,
        p_sistema: form.sistema,
        p_subsistema: form.subsistema,
        // A data é definida pelo banco: sempre o dia do envio.
        p_data: null,
        p_observacao: form.descricao.trim(),
      };
      if (enviados.length) params.p_arquivos = enviados;
      const { error: err } = await supabase.rpc('registrar_execucao_manutencao', params);
      if (err) throw err;
      setForm({ sistema: form.sistema, subsistema: form.subsistema, descricao: '' });
      setAnexos([]);
      setOk('Execução registrada.');
      onRegistrado?.();
    } catch (err) {
      if (enviados.length) await supabase.from('arquivos').delete().in('id', enviados);
      setError(mensagemSql(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel manut-execucao" onSubmit={registrar}>
      <header className="manut-execucao-head">
        <span className="manut-execucao-icon" aria-hidden="true"><Icon name="clipboard" size={20} /></span>
        <div>
          <h2>Registrar execução</h2>
          <p className="hint">Escolha o sistema construtivo, depois o subsistema, descreva o serviço e anexe os comprovantes.</p>
        </div>
      </header>
      <Alert error={error} ok={ok} />
      <div className="manut-execucao-grid">
        <Field label="Sistemas construtivos">
          <select
            value={criando === 'sistema' ? CRIAR_SISTEMA : form.sistema}
            onChange={(e) => escolherSistema(e.target.value)}
            required
          >
            <option value="">Selecione o sistema construtivo</option>
            {sistemas.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
            <option value={CRIAR_SISTEMA}>+ Criar novo sistema…</option>
          </select>
        </Field>
        <Field label="Data da execução">
          <input type="text" value={hojeLocal()} readOnly disabled />
        </Field>
      </div>
      {criando === 'sistema' ? (
        <NovoNome
          label="Nome do novo sistema construtivo"
          placeholder="Ex.: Sistema de combate a incêndio"
          onAdicionar={(nome, periodicidade) => adicionar(nome, periodicidade, false)}
          onCancelar={() => setCriando('')}
        />
      ) : form.sistema ? (
        <LinhaPeriodicidade
          key={form.sistema}
          atual={periodicidadeDe(form.sistema)}
          onSalvar={(periodicidade) => onPeriodicidade({ sistema: form.sistema }, periodicidade)}
        />
      ) : null}
      <Field label="Subsistemas">
        <select
          value={criando === 'subsistema' ? CRIAR_SUBSISTEMA : form.subsistema}
          onChange={(e) => escolherSubsistema(e.target.value)}
          disabled={!form.sistema || criando === 'sistema'}
          required
        >
          <option value="">
            {!form.sistema
              ? 'Escolha primeiro o sistema construtivo'
              : subsistemas.length ? `Selecione o subsistema de ${form.sistema}` : `Nenhum subsistema em ${form.sistema} ainda`}
          </option>
          {subsistemas.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
          {form.sistema ? <option value={CRIAR_SUBSISTEMA}>+ Criar novo subsistema…</option> : null}
        </select>
      </Field>
      {criando === 'subsistema' ? (
        <NovoNome
          label={`Novo subsistema de ${form.sistema}`}
          placeholder="Ex.: Água fria"
          vazio={vazioSub}
          onAdicionar={(nome, periodicidade) => adicionar(nome, periodicidade, true)}
          onCancelar={() => setCriando('')}
        />
      ) : form.subsistema && criando !== 'sistema' ? (
        <LinhaPeriodicidade
          key={`${form.sistema}-${form.subsistema}`}
          atual={periodicidadeDe(form.sistema, form.subsistema)}
          herdada={periodicidadeSistema}
          vazio={vazioSub}
          onSalvar={(periodicidade) => onPeriodicidade({ sistema: form.sistema, subsistema: form.subsistema }, periodicidade)}
        />
      ) : null}
      <p className="hint">A data da execução é registrada automaticamente como o dia do envio.</p>
      <Field label="Descrição">
        <textarea
          value={form.descricao}
          rows={4}
          onChange={(e) => setForm({ ...form, descricao: e.target.value })}
          placeholder="O que foi feito, por quem, observações…"
          required
        />
      </Field>
      <div className="manut-anexos">
        <span className="manut-anexos-label">Arquivos da execução</span>
        <label className="manut-anexos-drop">
          <input
            ref={fileRef}
            type="file"
            multiple
            onChange={(e) => adicionarArquivos(e.target.files)}
          />
          <Icon name="paperclip" size={18} />
          <span>Toque para anexar fotos, notas ou relatórios</span>
        </label>
        {anexos.length ? (
          <ul className="manut-anexos-lista">
            {anexos.map((file, index) => (
              <li key={`${file.name}-${index}`}>
                <Icon name={String(file.type).startsWith('image/') ? 'eye' : 'file'} size={15} />
                <span className="manut-anexos-nome">{file.name}</span>
                <small>{formatarTamanho(file.size)}</small>
                <button
                  type="button"
                  aria-label={`Remover ${file.name}`}
                  onClick={() => setAnexos((atual) => atual.filter((_, i) => i !== index))}
                >
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="manut-execucao-foot">
        <Btn type="submit" icon="check" disabled={busy}>
          {busy ? (anexos.length ? 'Enviando arquivos…' : 'Registrando…') : 'Registrar execução'}
        </Btn>
      </div>
    </form>
  );
}

export function ManutencaoPage() {
  const { condoId, session, cargoTipo, isGestaoTecnica } = useSession();
  const [rows, setRows] = useState([]);
  const [sistemasSalvos, setSistemasSalvos] = useState([]);
  const [subsistemasSalvos, setSubsistemasSalvos] = useState([]);
  const [periodicidades, setPeriodicidades] = useState({});
  const [avisoSistemas, setAvisoSistemas] = useState('');
  const [form, setForm] = useState({ sistema: '', sistemaNovo: '', periodicidade: 'mensal' });
  const [error, setError] = useState('');
  // Tela mock: os contatos dos avisos ficam só na memória desta página.
  const [avisosAberto, setAvisosAberto] = useState(false);
  const [contatosAvisos, setContatosAvisos] = useState({ whatsapps: [], emails: [] });
  const { editable, editing, showEditButton, canRole, toggleEditing } = useEditTela('manage_catalog');
  const registra = podeRegistrar(cargoTipo, isGestaoTecnica);
  // "Editar tela" também para o síndico/administrador, que cuidam dos documentos desta tela.
  const [editandoLocal, setEditandoLocal] = useState(false);
  const mostrarEditarTela = showEditButton || registra;
  const modoEdicao = showEditButton ? editing : editandoLocal;
  const alternarEdicao = showEditButton ? toggleEditing : () => setEditandoLocal((v) => !v);
  const ehMorador = String(cargoTipo || '').toLowerCase().trim() === 'morador';
  // Sistemas construtivos: lista padrão + salvos + os que já estão no cronograma.
  const sistemas = useMemo(() => {
    const mapa = new Map();
    function addNome(nome) {
      const texto = String(nome || '').trim();
      if (!texto) return;
      const chave = texto.toLocaleLowerCase('pt-BR');
      if (!mapa.has(chave)) mapa.set(chave, texto);
    }
    SUBSISTEMAS.forEach((item) => addNome(item.label));
    sistemasSalvos.forEach((nome) => addNome(nome));
    rows.forEach((row) => addNome(row.sistema));
    return [...mapa.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [sistemasSalvos, rows]);

  function subsistemasDe(sistema) {
    const chave = String(sistema || '').trim().toLocaleLowerCase('pt-BR');
    const nomes = new Map();
    subsistemasSalvos
      .filter((row) => String(row.sistema || '').trim().toLocaleLowerCase('pt-BR') === chave)
      .forEach((row) => {
        const k = String(row.nome || '').trim().toLocaleLowerCase('pt-BR');
        if (k && !nomes.has(k)) nomes.set(k, row.nome.trim());
      });
    return [...nomes.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }

  async function load() {
    const { data, error: err } = await supabase.from('manutencoes_preventivas').select('*').eq('condominio_id', condoId).order('proxima_execucao');
    if (err) setError(err.message);
    setRows(data || []);
    const salvos = await carregarSistemasManutencao(condoId);
    setSistemasSalvos(salvos.sistemas);
    setSubsistemasSalvos(salvos.subsistemas);
    setPeriodicidades(salvos.periodicidades);
    setAvisoSistemas(salvos.aviso);
  }

  useEffect(() => {
    if (!condoId || ehMorador) return;
    load();
  }, [condoId, ehMorador]);

  function periodicidadeDe(sistema, subsistema = '') {
    return periodicidades[chavePeriodicidade(sistema, subsistema)] || null;
  }

  /** Nome exatamente como está no banco (evita duplicar por maiúscula/minúscula). */
  function comoNoBanco({ sistema, subsistema }) {
    const sub = subsistema && subsistemasSalvos.find((row) => mesmoNome(row.sistema, sistema) && mesmoNome(row.nome, subsistema));
    if (sub) return { sistema: sub.sistema, subsistema: sub.nome };
    return { sistema: sistemasSalvos.find((nome) => mesmoNome(nome, sistema)) || sistema, subsistema };
  }

  function lembrarItem({ sistema, subsistema }) {
    if (!subsistema) {
      setSistemasSalvos((atual) => (atual.some((nome) => mesmoNome(nome, sistema)) ? atual : [...atual, sistema]));
      return;
    }
    setSubsistemasSalvos((atual) => (
      atual.some((row) => mesmoNome(row.sistema, sistema) && mesmoNome(row.nome, subsistema))
        ? atual
        : [...atual, { sistema, nome: subsistema }]
    ));
  }

  async function criarItem(alvo) {
    const item = comoNoBanco(alvo);
    await criarItemManutencao({ condoId, ...item });
    lembrarItem(item);
  }

  async function definirPeriodicidade(alvo, periodicidade) {
    const item = comoNoBanco(alvo);
    await salvarPeriodicidade({ condoId, ...item, periodicidade });
    lembrarItem(item);
    setPeriodicidades((atual) => ({
      ...atual,
      [chavePeriodicidade(item.sistema, item.subsistema)]: periodicidade
        ? { valor: Number(periodicidade.valor), unidade: periodicidade.unidade }
        : null,
    }));
  }

  async function add(e) {
    e.preventDefault();
    setError('');
    const sistema = String(form.sistema === CRIAR_SISTEMA ? form.sistemaNovo : form.sistema).trim();
    if (!sistema) {
      setError('Informe o sistema da manutenção.');
      return;
    }
    const proxima = addPeriod(hoje(), form.periodicidade, form.periodicidade_dias);
    const payload = {
      condominio_id: condoId,
      sistema,
      periodicidade: form.periodicidade,
      responsavel_id: session.user.id,
      proxima_execucao: proxima,
      ativo: true,
    };

    const rpc = await supabase.rpc('criar_manutencao_preventiva', {
      p_condominio_id: payload.condominio_id,
      p_sistema: payload.sistema,
      p_tipo: null,
      p_periodicidade: payload.periodicidade,
      p_observacoes: null,
      p_proxima_execucao: payload.proxima_execucao,
    });
    const mensagemRpc = rpc.error?.message || '';
    const funcaoAusente = /could not find the function|schema cache|does not exist/i.test(mensagemRpc);
    if (!rpc.error) {
      setForm({ sistema: '', sistemaNovo: '', periodicidade: 'mensal' });
      load();
      return;
    }
    if (!funcaoAusente) {
      setError(/row-level security/i.test(mensagemRpc)
        ? 'Rode o arquivo supabase/manutencao-preventiva.sql no SQL Editor do Supabase e tente de novo.'
        : mensagemRpc);
      return;
    }

    const { error: err } = await supabase.from('manutencoes_preventivas').insert(payload, { returning: 'minimal' });
    if (err) {
      const bloqueio = /row-level security/i.test(err.message || '');
      setError(bloqueio
        ? 'Rode o arquivo supabase/manutencao-preventiva.sql no SQL Editor do Supabase e tente de novo.'
        : err.message);
    } else {
      setForm({ sistema: '', sistemaNovo: '', periodicidade: 'mensal' });
      load();
    }
  }

  if (ehMorador) return <Navigate to="/visao-geral" replace />;

  return (
    <Page
      title="Manutenção preventiva das áreas comuns"
      lead="Documento de referência e registro das execuções do condomínio."
      actions={(
        <>
          {registra ? <Btn variant="ghost" icon="bell" onClick={() => setAvisosAberto(true)}>Avisos</Btn> : null}
          {registra ? <Btn to="/manutencao/relatorio" variant="ghost" icon="file">Relatório</Btn> : null}
          {mostrarEditarTela ? <EditTelaButton editing={modoEdicao} onToggle={alternarEdicao} /> : null}
        </>
      )}
    >
      <Alert error={error} />
      {registra && avisoSistemas ? <p className="hint">{avisoSistemas}</p> : null}
      <DocumentosManutencao
        condoId={condoId}
        userId={session?.user?.id}
        podeAnexar={registra}
        reordenar={registra && modoEdicao}
      />
      {registra ? (
        <RegistrarExecucao
          condoId={condoId}
          userId={session?.user?.id}
          sistemas={sistemas}
          subsistemasDe={subsistemasDe}
          periodicidadeDe={periodicidadeDe}
          onCriar={criarItem}
          onPeriodicidade={definirPeriodicidade}
          onRegistrado={load}
        />
      ) : null}

      {editable ? (
        <form className="panel stack" onSubmit={add} style={{ marginTop: 16 }}>
          <h2>Nova manutenção</h2>
          <Field label="Sistema">
            <select
              value={form.sistema}
              onChange={(e) => setForm({ ...form, sistema: e.target.value, sistemaNovo: '' })}
              required
            >
              <option value="">Selecione o sistema</option>
              {sistemas.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
              <option value={CRIAR_SISTEMA}>Criar sistema…</option>
            </select>
          </Field>
          {form.sistema === CRIAR_SISTEMA ? (
            <Field label="Nome do novo sistema">
              <input
                value={form.sistemaNovo}
                onChange={(e) => setForm({ ...form, sistemaNovo: e.target.value })}
                placeholder="Ex.: Elevadores"
                required
              />
            </Field>
          ) : null}
          <Field label="Periodicidade">
            <select value={form.periodicidade} onChange={(e) => setForm({ ...form, periodicidade: e.target.value })}>
              {Object.entries(PERIODICIDADE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </Field>
          <Btn type="submit" icon="check">Salvar</Btn>
        </form>
      ) : !canRole && !registra ? (
        <p className="hint" style={{ marginTop: 16 }}>Somente leitura. A Gestão Técnica e o administrador cadastram as manutenções.</p>
      ) : null}

      <AvisosManutencaoModal
        open={avisosAberto}
        contatos={contatosAvisos}
        onClose={() => setAvisosAberto(false)}
        onSalvar={(contatos) => { setContatosAvisos(contatos); setAvisosAberto(false); }}
      />
    </Page>
  );
}
