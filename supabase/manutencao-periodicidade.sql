-- Manutenção preventiva: periodicidade de cada sistema e de cada subsistema.
-- Ex.: 7 dias, 1 mês, 1 ano. Subsistema sem periodicidade usa a do sistema dele.
-- Pré-requisito: supabase/manutencao-sistemas-construtivos.sql já rodado.
-- Rode o ARQUIVO INTEIRO no SQL Editor do Supabase.

ALTER TABLE public.manutencao_sistemas
  ADD COLUMN IF NOT EXISTS periodicidade_valor integer,
  ADD COLUMN IF NOT EXISTS periodicidade_unidade text;
ALTER TABLE public.manutencao_sistemas
  DROP CONSTRAINT IF EXISTS manutencao_sistemas_periodicidade;
ALTER TABLE public.manutencao_sistemas
  ADD CONSTRAINT manutencao_sistemas_periodicidade CHECK (
    (periodicidade_valor IS NULL AND periodicidade_unidade IS NULL)
    OR (
      periodicidade_valor IS NOT NULL AND periodicidade_valor BETWEEN 1 AND 999
      AND periodicidade_unidade IS NOT NULL AND periodicidade_unidade IN ('dia', 'mes', 'ano')
    )
  );

ALTER TABLE public.manutencao_subsistemas
  ADD COLUMN IF NOT EXISTS periodicidade_valor integer,
  ADD COLUMN IF NOT EXISTS periodicidade_unidade text;
ALTER TABLE public.manutencao_subsistemas
  DROP CONSTRAINT IF EXISTS manutencao_subsistemas_periodicidade;
ALTER TABLE public.manutencao_subsistemas
  ADD CONSTRAINT manutencao_subsistemas_periodicidade CHECK (
    (periodicidade_valor IS NULL AND periodicidade_unidade IS NULL)
    OR (
      periodicidade_valor IS NOT NULL AND periodicidade_valor BETWEEN 1 AND 999
      AND periodicidade_unidade IS NOT NULL AND periodicidade_unidade IN ('dia', 'mes', 'ano')
    )
  );

NOTIFY pgrst, 'reload schema';
