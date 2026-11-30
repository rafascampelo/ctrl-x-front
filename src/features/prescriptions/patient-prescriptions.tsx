"use client";

import { useEffect, useState } from "react";
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useCare, useSessionError } from "@/features/care/care-area";
import { CareError, CareLoading, Feedback } from "@/features/care/states";
import { ApiError } from "@/services/api-client";
import {
  listPatientPrescriptions,
  logPrescriptionCompletion,
} from "@/services/prescriptions";
import styles from "./prescriptions.module.css";
import { localDateKey } from "./local-date";

function formatDate(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(iso));
}

export function PatientPrescriptions() {
  const { user } = useCare();
  const client = useQueryClient();
  const [notice, setNotice] = useState("");
  const [today, setToday] = useState(() => localDateKey(new Date()));

  useEffect(() => {
    const timer = window.setInterval(
      () => setToday(localDateKey(new Date())),
      60_000,
    );
    return () => window.clearInterval(timer);
  }, []);

  const query = useInfiniteQuery({
    queryKey: ["care", user.id, "prescriptions"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      listPatientPrescriptions(pageParam, signal),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    gcTime: 0,
  });

  const completeMutation = useMutation({
    mutationFn: (target: {
      prescriptionId: string;
      exerciseId: string;
      occurrenceDate: string;
    }) =>
      logPrescriptionCompletion(
        target.prescriptionId,
        target.exerciseId,
        target.occurrenceDate,
      ),
    onSuccess: async (completion, target) => {
      client.setQueryData<
        InfiniteData<Awaited<ReturnType<typeof listPatientPrescriptions>>, string | undefined>
      >(["care", user.id, "prescriptions"], (current) =>
        current && {
          ...current,
          pages: current.pages.map((page) => ({
            ...page,
            items: page.items.map((rx) =>
              rx.id === target.prescriptionId &&
              !rx.completions.some((item) => item.id === completion.id)
                ? { ...rx, completions: [...rx.completions, completion] }
                : rx,
            ),
          })),
        },
      );
      setNotice("Exercício concluído e registrado no seu histórico.");
      await client.invalidateQueries({
        queryKey: ["care", user.id, "prescriptions"],
      });
      await client.invalidateQueries({
        queryKey: ["care", user.id, "timeline"],
      });
    },
  });

  useSessionError(query.error || completeMutation.error);

  const isEndpointMissing =
    query.error instanceof ApiError && query.error.status === 404;

  const prescriptions = [
    ...new Map(
      (query.data?.pages.flatMap((p) => p.items) ?? []).map((item) => [
        item.id,
        item,
      ]),
    ).values(),
  ];

  return (
    <section className={styles.surface} aria-labelledby="patient-rx-title">
      <div className={styles.surfaceHeader}>
        <div>
          <h2 id="patient-rx-title">Suas rotinas de exercícios</h2>
          <p className={styles.subtitle}>
            Siga as orientações do seu fisioterapeuta e acompanhe o progresso de
            cada exercício prescrito.
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Atualizar
        </Button>
      </div>

      {isEndpointMissing && (
        <Feedback message="A tela de Prescrição de Exercícios está pronta e aguardando a ativação da rota /api/v1/me/prescriptions no back-end." />
      )}

      {!isEndpointMissing && (
        <Feedback
          error={completeMutation.error || query.error}
          message={notice}
        />
      )}

      {query.isPending ? (
        <CareLoading title="Carregando suas prescrições" />
      ) : query.isError && !query.data && !isEndpointMissing ? (
        <CareError
          error={query.error}
          retry={() => void query.refetch()}
          fetching={query.isFetching}
        />
      ) : prescriptions.length === 0 ? (
        <div className={styles.emptyState}>
          <p>
            Você ainda não possui rotinas de exercícios prescritas. Quando seu
            fisioterapeuta vinculado criar uma rotina, ela aparecerá aqui.
          </p>
        </div>
      ) : (
        <>
          <div className={styles.prescriptionsList}>
            {prescriptions.map((rx) => {
            const completedExerciseIds = new Set(
              rx.completions.flatMap((completion) =>
                completion.occurrence_date === today &&
                completion.exercise_id
                  ? [completion.exercise_id]
                  : [],
              ),
            );
            const completedCount = completedExerciseIds.size;
            const progressPercent = Math.round(
              (completedCount / rx.exercises.length) * 100,
            );
            const occurrenceComplete = completedCount === rx.exercises.length;

            return (
              <article key={rx.id} className={styles.prescriptionCard}>
                <div className={styles.cardTop}>
                  <div>
                    <h3 className={styles.cardTitle}>{rx.title}</h3>
                    <div className={styles.metaRow}>
                      <span>
                        Prescrito em {formatDate(rx.created_at)}
                        {rx.professional_name
                          ? ` por ${rx.professional_name}`
                          : ""}
                      </span>
                    </div>
                  </div>
                  <span className={styles.frequencyBadge}>{rx.frequency}</span>
                </div>

                {rx.clinical_notes && (
                  <p className={styles.clinicalNotes}>{rx.clinical_notes}</p>
                )}

                <ul className={styles.exerciseList}>
                  {rx.exercises.map((ex) => (
                    <li
                      key={ex.id}
                      className={styles.exerciseItem}
                    >
                      <div>
                        <p className={styles.exerciseName}>{ex.name}</p>
                        {ex.notes && (
                          <p className={styles.exerciseNotes}>{ex.notes}</p>
                        )}
                      </div>
                      <span className={styles.dosagePill}>
                        {ex.sets}x · {ex.reps}
                      </span>
                      <Button
                        variant="secondary"
                        className={
                          completedExerciseIds.has(ex.id)
                            ? styles.completedButton
                            : styles.exerciseCompletionButton
                        }
                        disabled={
                          completeMutation.isPending ||
                          completedExerciseIds.has(ex.id)
                        }
                        aria-label={
                          completedExerciseIds.has(ex.id)
                            ? `${ex.name}: concluído hoje`
                            : `Registrar ${ex.name} como concluído`
                        }
                        onClick={() => {
                          if (
                            completeMutation.isPending ||
                            completedExerciseIds.has(ex.id)
                          ) {
                            return;
                          }
                          setNotice("");
                          completeMutation.mutate({
                            prescriptionId: rx.id,
                            exerciseId: ex.id,
                            occurrenceDate: today,
                          });
                        }}
                      >
                        {completeMutation.isPending &&
                        completeMutation.variables?.prescriptionId === rx.id &&
                        completeMutation.variables.exerciseId === ex.id &&
                        completeMutation.variables.occurrenceDate === today
                          ? "Registrando…"
                          : completedExerciseIds.has(ex.id)
                            ? "Concluído"
                            : "Registrar"}
                      </Button>
                    </li>
                  ))}
                </ul>

                <div className={styles.cardFooter}>
                  <span className={styles.completionCount}>
                    <strong>
                      {completedCount} de {rx.exercises.length} exercícios
                    </strong>{" "}
                    concluídos hoje
                  </span>
                  <span className={styles.occurrenceStatus}>
                    {occurrenceComplete
                      ? "Treino completo"
                      : completedCount > 0
                        ? "Treino em andamento"
                        : "Treino não iniciado"}
                  </span>
                </div>
                <div
                  className={styles.progressTrack}
                  role="progressbar"
                  aria-label={`Progresso de ${rx.title} hoje`}
                  aria-valuenow={progressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={styles.progressFill}
                    style={{ transform: `scaleX(${progressPercent / 100})` }}
                  />
                </div>
              </article>
            );
            })}
          </div>
          {query.hasNextPage && (
            <Button
              variant="secondary"
              className={styles.loadMore}
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {query.isFetchingNextPage
                ? "Carregando…"
                : query.isFetchNextPageError
                  ? "Tentar carregar novamente"
                  : "Carregar mais prescrições"}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
