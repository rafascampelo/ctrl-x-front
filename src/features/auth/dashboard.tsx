"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ContentState } from "@/components/ui/content-state";
import { CareError, CareLoading } from "@/features/care/states";
import { getPatientCalendar, getPatientTimeline } from "@/services/timeline";
import { historyMonthKey } from "@/types/timeline";
import { getAllLinks, getAllPatients, getProfile } from "@/services/care";
import { getProfessionalActivity } from "@/services/professional-activity";
import { localDateKey } from "@/features/prescriptions/local-date";
import ui from "@/components/ui/ui.module.css";
import styles from "./dashboard.module.css";
import { authRequest, AuthError, dashboardPath, type User } from "./auth";

export function Dashboard({ role }: { role: User["role"] }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [activityDate, setActivityDate] = useState(() =>
    localDateKey(new Date()),
  );
  const [activityPatientId, setActivityPatientId] = useState("all");

  const session = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => authRequest("me"),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
  });

  useEffect(() => {
    if (session.data && session.data.role !== role) {
      router.replace(dashboardPath(session.data.role));
    }
  }, [session.data, role, router]);

  const userId = session.data?.id;
  const isValidRole = session.data?.role === role;

  const profile = useQuery({
    queryKey: ["care", userId, "profile"],
    queryFn: ({ signal }) => getProfile(userId!, role, signal),
    enabled: !!userId && isValidRole,
    gcTime: 0,
  });

  const links = useQuery({
    queryKey: ["care", userId, "links"],
    queryFn: ({ signal }) => getAllLinks(signal),
    enabled: !!userId && isValidRole,
    gcTime: 0,
  });

  const isProfessional = profile.data?.role === "PROFESSIONAL";

  const patientsQuery = useQuery({
    queryKey: ["care", userId, "patients", "all"],
    queryFn: ({ signal }) => getAllPatients(signal),
    enabled: !!userId && isProfessional,
    gcTime: 0,
  });
  const linkedPatients = patientsQuery.data ?? [];
  const selectedActivityPatientId =
    activityPatientId === "all" ||
    linkedPatients.some((linkedPatient) => linkedPatient.id === activityPatientId)
      ? activityPatientId
      : "all";

  const now = new Date();
  const todayKey = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  const month = historyMonthKey(now);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const activity = useQuery({
    queryKey: [
      "care",
      userId,
      "professional-activity",
      activityDate,
      timezone,
      selectedActivityPatientId,
    ],
    queryFn: ({ signal }) =>
      getProfessionalActivity({
        date: activityDate,
        timezone,
        ...(selectedActivityPatientId !== "all"
          ? { patientId: selectedActivityPatientId }
          : {}),
      }, signal),
    enabled:
      !!userId &&
      isProfessional &&
      patientsQuery.isSuccess &&
      patientsQuery.data.length > 0,
    staleTime: 30_000,
    refetchInterval: 300_000,
    gcTime: 0,
  });
  const calendarSummary = useQuery({
    queryKey: ["care", userId, "history", "calendar", month, timezone],
    queryFn: ({ signal }) => getPatientCalendar(month, timezone, signal),
    enabled: !!userId && isValidRole && role === "PATIENT",
    gcTime: 0,
  });
  const dailyRecords = useQuery({
    queryKey: ["care", userId, "timeline", todayKey, timezone],
    queryFn: ({ signal }) =>
      getPatientTimeline({ date: todayKey, timezone }, signal),
    enabled: !!userId && isValidRole && role === "PATIENT",
    gcTime: 0,
  });

  const monthlyDays = calendarSummary.data?.days ?? [];
  const finalizedRecords = monthlyDays.reduce(
    (total, day) => total + day.clinical_record_count,
    0,
  );
  const monthlyExerciseCompletions = monthlyDays.reduce(
    (total, day) => total + day.exercise_count,
    0,
  );
  const activeDaysCount = monthlyDays.filter(
    (day) =>
      day.pain_count > 0 ||
      day.exercise_count > 0 ||
      day.clinical_record_count > 0,
  ).length;
  const elapsedDaysInMonth = Math.max(now.getDate(), 1);
  const consistencyPercent = Math.min(
    100,
    Math.round((activeDaysCount / elapsedDaysInMonth) * 100),
  );

  if (
    session.isPending ||
    (session.error instanceof AuthError && session.error.status === 401) ||
    (session.data && session.data.role !== role)
  ) {
    return (
      <ContentState kind="loading" title="Verificando sua sessão">
        <p>Estamos preparando seu espaço de cuidado.</p>
      </ContentState>
    );
  }

  if (session.isError) {
    return (
      <ContentState
        kind="error"
        title="Não foi possível verificar sua sessão"
      >
        <p>Confira sua conexão e tente novamente.</p>
        <Button
          disabled={session.isFetching}
          onClick={() => void session.refetch()}
        >
          {session.isFetching ? "Verificando…" : "Tentar novamente"}
        </Button>
      </ContentState>
    );
  }

  const patient = role === "PATIENT";
  const firstName = profile.data?.full_name
    ? profile.data.full_name.trim().split(/\s+/)[0]
    : null;

  const activeLinks =
    links.data?.filter((link) => link.status === "active") ?? [];
  const pendingLinks =
    links.data?.filter((link) => link.status === "pending") ?? [];
  const todaySummary = monthlyDays.find((day) => day.date === todayKey);
  const todayPainCount = todaySummary?.pain_count ?? 0;
  const todayExerciseCount = todaySummary?.exercise_count ?? 0;
  const todayEvents =
    dailyRecords.data?.items.filter((event) => event.category !== "clinical_record") ?? [];

  const activityEvents = activity.data?.items ?? [];
  const painActivityCount = activityEvents.filter(
    (event) => event.category === "pain",
  ).length;
  const exerciseActivityCount = activityEvents.length - painActivityCount;

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback silencioso
    }
  }

  return (
    <section className={styles.page} aria-labelledby="dashboard-title">
      <header className={styles.header}>
        <div>
          <p className={ui.eyebrow}>Meu espaço · Ctrl X</p>
          <h1 id="dashboard-title">
            {firstName
              ? `Olá, ${firstName}.`
              : patient
                ? "Seu cuidado começa aqui."
                : "Um espaço para acompanhar."}
          </h1>
          <p className={styles.subtitle}>
            {patient
              ? "Acompanhe seu vínculo terapêutico, registre sua evolução diária e acesse seu histórico clínico."
              : "Gerencie pacientes, prontuários clínicos e rotinas de exercícios em um só lugar."}
          </p>

        </div>

        <div className={styles.headerActions}>
          <details className={styles.accountMenu}>
            <summary>
              <span>Minha conta</span>
              <span className={styles.menuIcon} aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
            </summary>
            <div className={styles.accountMenuPanel}>
              <div className={styles.accountHeader}>
                <div className={styles.avatar} aria-hidden="true">
                  {(firstName?.[0] ?? session.data.email[0]).toUpperCase()}
                </div>
                <div>
                  <strong className={styles.accountName}>
                    {profile.data?.full_name || "Sua conta"}
                  </strong>
                  <span className={styles.accountRole}>
                    {patient ? "Paciente" : "Fisioterapeuta"}
                  </span>
                </div>
              </div>
              <dl className={styles.accountList}>
                <dt>E-mail cadastrado</dt>
                <dd>{session.data.email}</dd>
                {profile.data?.role === "PROFESSIONAL" && (
                  <>
                    <dt>Código para vínculo</dt>
                    <dd className={styles.copyBox}>
                      <code className={styles.code}>{profile.data.id}</code>
                      <button
                        type="button"
                        className={styles.copyButton}
                        onClick={() => void copyCode(profile.data!.id)}
                      >
                        {copied ? "Copiado!" : "Copiar código"}
                      </button>
                    </dd>
                  </>
                )}
              </dl>
              <nav aria-label="Atalhos da conta" className={styles.accountMenuLinks}>
                <Link href={patient ? "/patient/profile" : "/professional/profile"}>
                  Editar meu perfil
                </Link>
                <Link href={patient ? "/patient/physiotherapist" : "/professional/patients"}>
                  {patient ? "Gerenciar fisioterapeuta" : "Gerenciar pacientes"}
                </Link>
              </nav>
            </div>
          </details>
        </div>
      </header>

      {patient ? (
        <section className={styles.dailySummary} aria-labelledby="daily-summary-title">
          <div className={styles.dailyHeading}>
            <div>
              <p className={ui.eyebrow}>Seu dia</p>
              <h2 id="daily-summary-title">Registros de hoje</h2>
              <p className={styles.dailyDate}>
                {new Intl.DateTimeFormat("pt-BR", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                }).format(now)}
              </p>
            </div>
          </div>
          {calendarSummary.isPending ? (
            <CareLoading title="Carregando seus registros de hoje" />
          ) : calendarSummary.isError ? (
            <CareError
              error={calendarSummary.error}
              fetching={calendarSummary.isFetching}
              retry={() => void calendarSummary.refetch()}
            />
          ) : (
            <>
              <dl className={styles.dailyCounts}>
                <div>
                  <dt>Dores registradas</dt>
                  <dd>{todayPainCount}</dd>
                </div>
                <div>
                  <dt>Exercícios concluídos</dt>
                  <dd>{todayExerciseCount}</dd>
                </div>
              </dl>
              <p className={styles.dailyMessage}>
                {todayPainCount + todayExerciseCount === 0
                  ? "Você ainda não registrou exercícios concluídos ou dores hoje."
                  : "Registros feitos hoje:"}
              </p>
              {todayPainCount + todayExerciseCount > 0 && (
                dailyRecords.isPending ? (
                  <CareLoading title="Carregando detalhes dos registros" />
                ) : dailyRecords.isError ? (
                  <CareError
                    error={dailyRecords.error}
                    fetching={dailyRecords.isFetching}
                    retry={() => void dailyRecords.refetch()}
                  />
                ) : todayEvents.length > 0 ? (
                  <ul className={styles.dailyEventList}>
                    {todayEvents.slice(0, 3).map((event) => (
                      <li key={`${event.category}-${event.id}`}>
                        <div>
                          <strong>
                            {event.category === "pain" ? "Dor registrada" : "Exercício concluído"}
                          </strong>
                          <p>{event.title}</p>
                        </div>
                        <time dateTime={event.occurred_at}>
                          {new Intl.DateTimeFormat("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          }).format(new Date(event.occurred_at))}
                        </time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.dailyMessage} role="status">
                    Há registros contabilizados, mas não foi possível exibir os detalhes agora.
                  </p>
                )
              )}
              <div className={styles.dailyActions}>
                <Link href="/patient/pain-diary" className={ui.button}>
                  Registrar dor
                </Link>
                <Link href="/patient/exercises" className={[ui.button, ui.secondary].join(" ")}>
                  Registrar exercício
                </Link>
                <Link href="/patient/timeline" className={styles.historyLink}>
                  Ver histórico diário
                </Link>
              </div>
            </>
          )}
        </section>
      ) : (
      <div className={styles.metricsGrid}>
        <article className={styles.metricCard}>
          <span className={styles.metricLabel}>
            {patient ? "Acompanhamento ativo" : "Pacientes ativos"}
          </span>
          <strong className={styles.metricValue}>
            {links.isPending
              ? "—"
              : patient
                ? activeLinks.length > 0
                  ? "Conectado"
                  : "Sem vínculo"
                : activeLinks.length}
          </strong>
          <span className={styles.metricHint}>
            {patient
              ? activeLinks.length > 0
                ? "Fisioterapeuta autorizado"
                : "Conecte-se usando o código do profissional"
              : activeLinks.length === 1
                ? "1 paciente em acompanhamento"
                : `${activeLinks.length} pacientes vinculados`}
          </span>
        </article>

        <article className={styles.metricCard}>
          <span className={styles.metricLabel}>Solicitações pendentes</span>
          <strong className={styles.metricValue}>
            {links.isPending ? "—" : pendingLinks.length}
          </strong>
          <span className={styles.metricHint}>
            {pendingLinks.length > 0
              ? patient
                ? "Aguardando aceite do fisioterapeuta"
                : "Novos pedidos aguardando sua resposta"
              : "Nenhuma pendência no momento"}
          </span>
        </article>

        <article className={styles.metricCard}>
          <span className={styles.metricLabel}>
            Status da conta
          </span>
          <strong className={styles.metricValue}>
            {profile.data?.role === "PATIENT" ||
            (profile.data?.role === "PROFESSIONAL" && profile.data.account_status === "active")
              ? "Ativa"
              : "—"}
          </strong>
          <span className={styles.metricHint}>
            {profile.data?.role === "PROFESSIONAL" &&
            profile.data.crefito_region &&
            profile.data.crefito_number
              ? `CREFITO-${profile.data.crefito_region} · ${profile.data.crefito_number}`
              : session.data.email}
          </span>
        </article>
      </div>
      )}

      <div className={styles.layout}>
        <div className={styles.primaryColumn}>
          {patient && (
            <section className={styles.surface} aria-labelledby="history-summary-title">
              <div className={styles.surfaceHeader}>
                <div>
                  <p className={ui.eyebrow}>Panorama mensal</p>
                  <h2 id="history-summary-title">
                    Resumo de{" "}
                    <span className={styles.monthCapitalized}>
                      {new Intl.DateTimeFormat("pt-BR", {
                        month: "long",
                        year: "numeric",
                      }).format(now)}
                    </span>
                  </h2>
                  <p className={styles.metricHint}>
                    Acompanhe sua frequência de registros e evolução clínica no mês atual.
                  </p>
                </div>
                <Link href="/patient/timeline" className={ui.button}>
                  Abrir calendário
                </Link>
              </div>

              {calendarSummary.isPending ? (
                <CareLoading title="Carregando resumo do mês" />
              ) : calendarSummary.isError ? (
                <CareError
                  error={calendarSummary.error}
                  fetching={calendarSummary.isFetching}
                  retry={() => void calendarSummary.refetch()}
                />
              ) : (
                <div className={styles.monthlyPanel}>
                  <div className={styles.monthlyProgressBox}>
                    <div className={styles.monthlyProgressTop}>
                      <span>
                        Dias com acompanhamento registrado:{" "}
                        <strong>
                          {activeDaysCount} de {elapsedDaysInMonth}{" "}
                          {elapsedDaysInMonth === 1 ? "dia" : "dias"}
                        </strong>
                      </span>
                      <span className={styles.monthlyPercentBadge}>
                        {consistencyPercent}% de constância
                      </span>
                    </div>
                    <div
                      className={styles.monthlyProgressTrack}
                      role="progressbar"
                      aria-valuenow={consistencyPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Constância de registros no mês"
                    >
                      <div
                        className={styles.monthlyProgressFill}
                        style={{ width: `${consistencyPercent}%` }}
                      />
                    </div>
                  </div>

                  <dl className={styles.historyMetrics}>
                    <div className={styles.historyStatCard}>
                      <dt>Exercícios concluídos</dt>
                      <dd>{monthlyExerciseCompletions}</dd>
                      <span className={styles.historyStatHint}>
                        {monthlyExerciseCompletions === 1
                          ? "1 exercício registrado no mês"
                          : `${monthlyExerciseCompletions} exercícios registrados no mês`}
                      </span>
                    </div>

                    <div className={styles.historyStatCard}>
                      <dt>Registros de dor</dt>
                      <dd>{calendarSummary.data.pain.count}</dd>
                      <span className={styles.historyStatHint}>
                        {calendarSummary.data.pain.count > 0
                          ? `Média ${calendarSummary.data.pain.average_intensity?.toLocaleString("pt-BR")}/10 · Última ${calendarSummary.data.pain.latest_intensity}/10`
                          : "Nenhum episódio registrado"}
                      </span>
                    </div>

                    <div className={styles.historyStatCard}>
                      <dt>Prontuários finalizados</dt>
                      <dd>{finalizedRecords}</dd>
                      <span className={styles.historyStatHint}>
                        {finalizedRecords === 1
                          ? "1 avaliação clínica disponível"
                          : `${finalizedRecords} avaliações clínicas disponíveis`}
                      </span>
                    </div>
                  </dl>

                  {activeDaysCount === 0 && (
                    <div className={styles.monthlyEmptyBanner}>
                      <p>
                        Você ainda não possui registros neste mês. Comece registrando como está sua dor hoje ou concluindo um exercício prescrito.
                      </p>
                      <Link
                        href="/patient/pain-diary"
                        className={[ui.button, ui.secondary, styles.smallBtn].join(" ")}
                      >
                        + Registrar primeira entrada
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
          {patient && (
            <section
              className={styles.surface}
              aria-labelledby="care-status-title"
            >
              <div className={styles.surfaceHeader}>
                <div>
                  <p className={ui.eyebrow}>Relação de cuidado</p>
                  <h2 id="care-status-title">Seu fisioterapeuta</h2>
                </div>
                <Link
                  href="/patient/physiotherapist"
                  className={ui.button}
                >
                  {activeLinks.length > 0
                    ? "Gerenciar vínculo"
                    : "Conectar fisioterapeuta"}
                </Link>
              </div>
              {activeLinks.length > 0 ? (
                <div className={styles.statusBox}>
                  <p className={styles.statusText}>
                    Você possui um fisioterapeuta autorizado para acompanhar sua
                    evolução clínica.
                  </p>
                  <div className={styles.codeRow}>
                    <span className={styles.codeLabel}>
                      Código do profissional:
                    </span>
                    <code className={styles.inlineCode}>
                      {activeLinks[0].professional_id}
                    </code>
                  </div>
                </div>
              ) : (
                <div className={styles.emptyBox}>
                  <p>
                    Você ainda não está vinculado a nenhum fisioterapeuta. Peça o{" "}
                    <strong>código de vínculo</strong> ao seu profissional e
                    envie uma solicitação para iniciar seu acompanhamento.
                  </p>
                </div>
              )}
            </section>
          )}

          {patient ? (
            <section className={styles.surface} aria-labelledby="roadmap-title">
              <p className={ui.eyebrow}>Acesso rápido</p>
              <h2 id="roadmap-title">Módulos clínicos do Ctrl X</h2>
              <p className={styles.mutedText}>
                Acesse diretamente qualquer ferramenta do seu acompanhamento:
              </p>
              <div className={styles.modulesGrid}>
                <Link
                  href="/patient/pain-diary"
                  className={styles.moduleItem}
                  style={{ textDecoration: "none" }}
                >
                  <span className={styles.moduleTag}>Módulo 04 · Dor</span>
                  <h3>Diário de Dor (EVA)</h3>
                  <p>Registre intensidade de 0 a 10 e região corporal.</p>
                </Link>

                <Link
                  href="/patient/exercises"
                  className={styles.moduleItem}
                  style={{ textDecoration: "none" }}
                >
                  <span className={styles.moduleTag}>Módulo 07 · Reabilitação</span>
                  <h3>Exercícios Prescritos</h3>
                  <p>Consulte séries, repetições e registre cada exercício concluído.</p>
                </Link>

                <Link
                  href="/patient/documents"
                  className={styles.moduleItem}
                  style={{ textDecoration: "none" }}
                >
                  <span className={styles.moduleTag}>Módulo 09 · OCR</span>
                  <h3>Documentos &amp; Exames</h3>
                  <p>
                    Envio privado de laudos e validação humana do texto extraído.
                  </p>
                </Link>
              </div>
            </section>
          ) : (
            <section
              className={styles.surface}
              aria-labelledby="professional-activity-title"
            >
              <div className={styles.surfaceHeader}>
                <div>
                  <p className={ui.eyebrow}>Atividade do dia</p>
                  <h2 id="professional-activity-title">
                    Registros dos pacientes
                  </h2>
                  <p className={styles.mutedText}>
                    Dores registradas e exercícios concluídos no dia selecionado.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  disabled={
                    patientsQuery.isPending || activity.isFetching
                  }
                  onClick={() => void activity.refetch()}
                >
                  Atualizar
                </Button>
              </div>

              <div className={styles.activityFilters}>
                <div className={styles.activityFilter}>
                  <label htmlFor="professional-activity-date">Dia</label>
                  <input
                    id="professional-activity-date"
                    type="date"
                    required
                    value={activityDate}
                    max={todayKey}
                    onChange={(event) => {
                      if (event.target.value) {
                        setActivityDate(event.target.value);
                      }
                    }}
                  />
                </div>
                <div className={styles.activityFilter}>
                  <label htmlFor="professional-activity-patient">
                    Paciente
                  </label>
                  <select
                    id="professional-activity-patient"
                    value={selectedActivityPatientId}
                    disabled={
                      patientsQuery.isPending ||
                      patientsQuery.isError ||
                      linkedPatients.length === 0
                    }
                    onChange={(event) =>
                      setActivityPatientId(event.target.value)
                    }
                  >
                    <option value="all">Todos os pacientes</option>
                    {linkedPatients.map((linkedPatient) => (
                      <option key={linkedPatient.id} value={linkedPatient.id}>
                        {linkedPatient.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                {activityDate !== todayKey && (
                  <Button
                    variant="secondary"
                    onClick={() => setActivityDate(todayKey)}
                  >
                    Hoje
                  </Button>
                )}
              </div>

              {patientsQuery.isPending ? (
                <CareLoading title="Carregando pacientes vinculados" />
              ) : patientsQuery.isError ? (
                <CareError
                  error={patientsQuery.error}
                  fetching={patientsQuery.isFetching}
                  retry={() => void patientsQuery.refetch()}
                />
              ) : patientsQuery.data.length === 0 ? (
                <p className={styles.monitorEmpty}>
                  Nenhum paciente ativo para acompanhar. Os registros aparecerão
                  aqui quando houver pacientes vinculados.
                </p>
              ) : activity.isPending ? (
                <CareLoading title="Carregando registros dos pacientes" />
              ) : activity.isError ? (
                <CareError
                  error={activity.error}
                  fetching={activity.isFetching}
                  retry={() => void activity.refetch()}
                />
              ) : activityEvents.length > 0 ? (
                <>
                  <dl
                    className={styles.activityCounts}
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    <div>
                      <dt>Registros de dor</dt>
                      <dd>{painActivityCount}</dd>
                    </div>
                    <div>
                      <dt>Exercícios concluídos</dt>
                      <dd>{exerciseActivityCount}</dd>
                    </div>
                  </dl>
                  <ul
                    className={styles.activityList}
                    aria-label="Atividade dos pacientes no dia selecionado"
                  >
                    {activityEvents.map((event) => (
                      <li
                        key={`${event.category}-${event.id}`}
                        className={styles.activityRow}
                      >
                        <div className={styles.activityEvent}>
                          <strong className={styles.activityPatient}>
                            {event.patient_name}
                          </strong>
                          <span
                            className={styles.activityCategory}
                            data-category={event.category}
                          >
                            {event.category === "pain"
                              ? "Dor registrada"
                              : "Exercício concluído"}
                          </span>
                          <p className={styles.activityTitle}>
                            {event.category === "pain"
                              ? `${event.region ?? "Região não informada"} · intensidade ${event.intensity ?? "—"}/10`
                              : event.title}
                          </p>
                          {event.category === "exercise" && event.summary && (
                            <p className={styles.activitySummary}>
                              Prescrição: {event.summary}
                            </p>
                          )}
                        </div>
                        <time dateTime={event.occurred_at}>
                          {new Intl.DateTimeFormat("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: timezone,
                          }).format(new Date(event.occurred_at))}
                        </time>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className={styles.monitorEmpty}>
                  Nenhum registro de dor ou exercício encontrado para esse dia.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </section>
  );
}