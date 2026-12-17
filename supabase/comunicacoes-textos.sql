-- Troca o termo "chamado" por "comunicação" nos textos que o próprio banco escreve:
--   * notificação de mudança de status ("Status do chamado atualizado");
--   * histórico da abertura ("Chamado aberto"), que aparece na linha do tempo e no PDF da rastreabilidade;
--   * mensagens de erro das funções de abrir, conversar e avaliar.
-- Não mexe em tabelas, colunas nem na lógica: lê cada função como ela está hoje no banco,
-- troca só os textos entre aspas e grava de novo (permissões e gatilhos continuam iguais).
-- Também atualiza as notificações e o histórico que já existem.
-- Pode rodar mais de uma vez. Rode o ARQUIVO INTEIRO no SQL Editor do Supabase.

-- 1) Funções: troca os textos dentro de cada função que ainda tem algum deles.
DO $$
DECLARE
  trocas text[][] := ARRAY[
    ARRAY['''Status do chamado atualizado''', '''Status da comunicação atualizado'''],
    ARRAY['''Chamado aberto pela Administração do condomínio''', '''Comunicação aberta pela Administração do condomínio'''],
    ARRAY['''Chamado aberto''', '''Comunicação aberta'''],
    ARRAY['''Informe o título do chamado''', '''Informe o título da comunicação'''],
    ARRAY['''Somente o morador ou a Administração do condomínio podem abrir chamado''', '''Somente o morador ou a Administração do condomínio podem abrir comunicação'''],
    ARRAY['''Sem permissão para o chat deste chamado''', '''Sem permissão para o chat desta comunicação'''],
    ARRAY['''Chamado não encontrado''', '''Comunicação não encontrada'''],
    ARRAY['''A avaliação fica disponível quando o chamado é concluído''', '''A avaliação fica disponível quando a comunicação é concluída'''],
    -- Título reserva da notificação, quando a comunicação não tem título: COALESCE(NEW.titulo, 'Chamado')
    ARRAY['''Chamado'')', '''Comunicação'')']
  ];
  f record;
  def text;
  novo text;
  i int;
BEGIN
  FOR f IN
    SELECT p.oid, p.oid::regprocedure AS nome
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
      )
  LOOP
    def := pg_get_functiondef(f.oid);
    novo := def;
    FOR i IN 1 .. array_length(trocas, 1) LOOP
      novo := replace(novo, trocas[i][1], trocas[i][2]);
    END LOOP;
    IF novo IS DISTINCT FROM def THEN
      EXECUTE novo;
      RAISE NOTICE 'Textos atualizados em %', f.nome;
    END IF;
  END LOOP;
END;
$$;

-- 2) Notificações que já foram enviadas.
UPDATE public.notificacoes
SET titulo = 'Status da comunicação atualizado'
WHERE titulo = 'Status do chamado atualizado';

UPDATE public.notificacoes
SET corpo = 'Comunicação' || substr(corpo, length('Chamado') + 1)
WHERE tipo = 'status_chamado'
  AND corpo LIKE 'Chamado: %';

-- 3) Histórico de abertura já gravado (linha do tempo e PDF da rastreabilidade).
UPDATE public.chamado_status_historico
SET observacao = 'Comunicação aberta pela Administração do condomínio'
WHERE observacao = 'Chamado aberto pela Administração do condomínio';

UPDATE public.chamado_status_historico
SET observacao = 'Comunicação aberta'
WHERE observacao = 'Chamado aberto';

-- Conferir: deve voltar vazio (nenhuma função com os textos antigos).
-- SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
-- WHERE n.nspname = 'public' AND p.prokind = 'f'
--   AND pg_get_functiondef(p.oid) ~ '(Status do chamado|Chamado aberto|título do chamado|abrir chamado|deste chamado|Chamado não|o chamado é|''Chamado''\))';
