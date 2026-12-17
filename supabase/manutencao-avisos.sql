-- Avisos da manutenção preventiva por e-mail.
--   * manutencao_avisos_config: quem recebe (e-mails / WhatsApps) e com quantos dias de antecedência.
--   * manutencao_vencimentos(): próxima data de cada subsistema = última execução + periodicidade.
--   * manutencao_avisos_enviados: registro do que já foi enviado (o mesmo aviso não sai duas vezes).
-- O envio é feito pela função supabase/functions/avisos-manutencao (veja o LEIA-ME de lá).
-- Pré-requisito: manutencao-sistemas-construtivos.sql e manutencao-periodicidade.sql já rodados.
-- Rode o ARQUIVO INTEIRO no SQL Editor do Supabase.

-- 1) Contatos e antecedência, um registro por condomínio.
CREATE TABLE IF NOT EXISTS public.manutencao_avisos_config (
  condominio_id uuid PRIMARY KEY REFERENCES public.condominios(id) ON DELETE CASCADE,
  emails text[] NOT NULL DEFAULT '{}',
  whatsapps text[] NOT NULL DEFAULT '{}',
  dias_antecedencia integer NOT NULL DEFAULT 7 CHECK (dias_antecedencia BETWEEN 1 AND 90),
  ativo boolean NOT NULL DEFAULT true,
  atualizado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.manutencao_avisos_config TO authenticated;
ALTER TABLE public.manutencao_avisos_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mavc_select ON public.manutencao_avisos_config;
DROP POLICY IF EXISTS mavc_write ON public.manutencao_avisos_config;
CREATE POLICY mavc_select ON public.manutencao_avisos_config
  FOR SELECT TO authenticated
  USING (public.pode_registrar_manutencao(condominio_id));
CREATE POLICY mavc_write ON public.manutencao_avisos_config
  FOR ALL TO authenticated
  USING (public.pode_registrar_manutencao(condominio_id))
  WITH CHECK (public.pode_registrar_manutencao(condominio_id));

-- 2) Avisos já enviados (evita repetir o mesmo aviso).
--    tipo: 'antecedencia' (está chegando) ou 'vencimento' (venceu hoje ou está atrasada).
CREATE TABLE IF NOT EXISTS public.manutencao_avisos_enviados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  condominio_id uuid NOT NULL REFERENCES public.condominios(id) ON DELETE CASCADE,
  sistema text NOT NULL,
  subsistema text NOT NULL,
  data_prevista date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('antecedencia', 'vencimento')),
  destinatarios text[] NOT NULL DEFAULT '{}',
  enviado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (condominio_id, sistema, subsistema, data_prevista, tipo)
);

CREATE INDEX IF NOT EXISTS manutencao_avisos_enviados_condo_idx
  ON public.manutencao_avisos_enviados (condominio_id, enviado_em DESC);

GRANT SELECT ON TABLE public.manutencao_avisos_enviados TO authenticated;
ALTER TABLE public.manutencao_avisos_enviados ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS maven_select ON public.manutencao_avisos_enviados;
CREATE POLICY maven_select ON public.manutencao_avisos_enviados
  FOR SELECT TO authenticated
  USING (public.pode_registrar_manutencao(condominio_id));
-- Só a função de envio (service role) grava aqui.

-- 3) Próxima execução de cada subsistema.
--    Periodicidade: a do subsistema; sem ela, a do sistema. Sem execução registrada ainda, não há data.
--    "Hoje" é o dia em Brasília.
CREATE OR REPLACE FUNCTION public.manutencao_vencimentos(p_condominio_id uuid DEFAULT NULL)
RETURNS TABLE (
  condominio_id uuid,
  condominio_nome text,
  sistema text,
  subsistema text,
  periodicidade_valor integer,
  periodicidade_unidade text,
  ultima_execucao date,
  proxima_execucao date,
  dias_restantes integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH itens AS (
    SELECT
      sub.condominio_id,
      sub.sistema,
      sub.nome AS subsistema,
      COALESCE(sub.periodicidade_valor, sis.periodicidade_valor) AS valor,
      CASE WHEN sub.periodicidade_valor IS NOT NULL THEN sub.periodicidade_unidade ELSE sis.periodicidade_unidade END AS unidade
    FROM public.manutencao_subsistemas sub
    LEFT JOIN public.manutencao_sistemas sis
      ON sis.condominio_id = sub.condominio_id
     AND lower(trim(sis.nome)) = lower(trim(sub.sistema))
    WHERE sub.sistema <> ''
      AND (p_condominio_id IS NULL OR sub.condominio_id = p_condominio_id)
  ),
  ultimas AS (
    SELECT
      r.condominio_id,
      lower(trim(COALESCE(NULLIF(r.sistema, ''), r.subsistema))) AS sistema_k,
      lower(trim(r.subsistema)) AS subsistema_k,
      max(r.data_execucao) AS ultima
    FROM public.manutencao_registros r
    WHERE p_condominio_id IS NULL OR r.condominio_id = p_condominio_id
    GROUP BY 1, 2, 3
  ),
  calculado AS (
    SELECT
      i.condominio_id,
      i.sistema,
      i.subsistema,
      i.valor,
      i.unidade,
      u.ultima,
      (u.ultima + CASE i.unidade
        WHEN 'dia' THEN make_interval(days => i.valor)
        WHEN 'mes' THEN make_interval(months => i.valor)
        WHEN 'ano' THEN make_interval(years => i.valor)
      END)::date AS proxima
    FROM itens i
    JOIN ultimas u
      ON u.condominio_id = i.condominio_id
     AND u.sistema_k = lower(trim(i.sistema))
     AND u.subsistema_k = lower(trim(i.subsistema))
    WHERE i.valor IS NOT NULL AND i.unidade IS NOT NULL
  )
  SELECT
    c.condominio_id,
    co.nome::text,
    c.sistema,
    c.subsistema,
    c.valor,
    c.unidade,
    c.ultima,
    c.proxima,
    (c.proxima - (now() AT TIME ZONE 'America/Sao_Paulo')::date)::integer
  FROM calculado c
  JOIN public.condominios co ON co.id = c.condominio_id
  ORDER BY c.condominio_id, c.proxima, c.sistema, c.subsistema;
$$;

-- Só a função de envio (service role) chama isto: lê todos os condomínios.
REVOKE ALL ON FUNCTION public.manutencao_vencimentos(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.manutencao_vencimentos(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manutencao_vencimentos(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
