"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useCare, useSessionError } from "@/features/care/care-area";
import { CareError, CareLoading, Feedback } from "@/features/care/states";
import {
  createPainRecord,
  deletePainRecord,
  listPainRecords,
  updatePainRecord,
} from "@/services/pain";
import {
  BODY_REGIONS,
  formatBodyRegion,
  getPainSeverity,
  painRecordCreateSchema,
  type PainRecordInput,
  type PainRecordUpdateInput,
} from "@/types/pain";
import styles from "./pain-diary.module.css";

type PainEditDraft = Omit<PainRecordInput, "occurred_at"> & {
  occurredAtLocal: string;
};

function formatRecordTimestamp(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function formatLocalDateTimeInput(iso: string) {
  const date = new Date(iso);
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 19);
}

export function PainDiary() {
  const { user } = useCare();
  const client = useQueryClient();
  const [savedNotice, setSavedNotice] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [editing, setEditing] = useState<{
    id: string;
    values: PainEditDraft;
  } | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<string | null>(
    null,
  );

  const {
    register,
    handleSubmit,
    control,
    setValue,
    reset,
    formState: { errors },
  } = useForm<PainRecordInput>({
    resolver: zodResolver(painRecordCreateSchema),
    defaultValues: {
      region: "lombar",
      intensity: 3,
      description: "",
    },
  });

  const selectedRegion = useWatch({ control, name: "region" });
  const selectedIntensity = useWatch({ control, name: "intensity" }) ?? 0;
  const severity = getPainSeverity(selectedIntensity);
  const invalidPeriod = !!startDate && !!endDate && startDate > endDate;

  async function invalidatePainHistory() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["care", user.id, "pain-records"] }),
      client.invalidateQueries({ queryKey: ["care", user.id, "history"] }),
      client.invalidateQueries({ queryKey: ["care", user.id, "timeline"] }),
    ]);
  }

  const historyQuery = useInfiniteQuery({
    queryKey: ["care", user.id, "pain-records", { startDate, endDate }],
    enabled: !invalidPeriod,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      listPainRecords(
        {
          cursor: pageParam,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        },
        signal,
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    gcTime: 0,
  });

  const createMutation = useMutation({
    mutationFn: createPainRecord,
    onSuccess: async () => {
      setSavedNotice("Registro de dor salvo no seu histórico.");
      reset({
        region: selectedRegion,
        intensity: selectedIntensity,
        description: "",
      });
      await invalidatePainHistory();
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: PainRecordUpdateInput }) =>
      updatePainRecord(id, values),
    onSuccess: async () => {
      setEditing(null);
      setDeleteConfirmation(null);
      setSavedNotice("Registro atualizado no seu histórico.");
      await invalidatePainHistory();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deletePainRecord,
    onSuccess: async () => {
      setDeleteConfirmation(null);
      setSavedNotice("Registro removido do seu diário.");
      await invalidatePainHistory();
    },
  });

  const mutationError =
    createMutation.error || updateMutation.error || deleteMutation.error;
  useSessionError(historyQuery.error || mutationError);

  const records = [
    ...new Map(
      (historyQuery.data?.pages.flatMap((p) => p.items) ?? []).map((item) => [
        item.id,
        item,
      ]),
    ).values(),
  ];

  return (
    <div className={styles.grid}>
      {/* Coluna Esquerda: Formulário Mobile-First */}
      <section className={styles.surface} aria-labelledby="new-pain-title">
        <div className={styles.surfaceHeader}>
          <div>
            <h2 id="new-pain-title">Novo registro de dor</h2>
            <p className={styles.subtitle}>
              Toque na região do corpo e escolha a intensidade atual.
            </p>
          </div>
        </div>

        <Feedback error={mutationError} message={savedNotice} />

        <form
          className={styles.form}
          noValidate
          aria-busy={createMutation.isPending}
          onSubmit={handleSubmit((values) => {
            setSavedNotice("");
            createMutation.mutate(values);
          })}
        >
          {/* Mapa Corporal Interativo + Chips */}
          <div className={styles.field}>
            <span className={styles.label}>1. Onde você sente desconforto?</span>
            <input type="hidden" {...register("region")} />

            <div className={styles.bodySelector}>
              <div className={styles.silhouetteBox}>
                <svg
                  viewBox="0 0 120 220"
                  className={styles.silhouetteSvg}
                  role="img"
                  aria-label="Mapa corporal interativo para seleção de região"
                >
                  {/* Silhueta Anatômica Simplificada */}
                  <circle cx="60" cy="22" r="14" fill="#d7e3de" />
                  <rect x="40" y="42" width="40" height="68" rx="14" fill="#d7e3de" />
                  <rect x="20" y="46" width="14" height="58" rx="7" fill="#d7e3de" />
                  <rect x="86" y="46" width="14" height="58" rx="7" fill="#d7e3de" />
                  <rect x="42" y="114" width="15" height="86" rx="7" fill="#d7e3de" />
                  <rect x="63" y="114" width="15" height="86" rx="7" fill="#d7e3de" />

                  {/* Pontos Clicáveis (Hotspots) */}
                  <circle
                    cx="60"
                    cy="38"
                    r="6"
                    className={[
                      styles.hotspot,
                      selectedRegion === "cervical" ? styles.hotspotActive : "",
                    ].join(" ")}
                    onClick={() =>
                      setValue("region", "cervical", { shouldValidate: true })
                    }
                  >
                    <title>Cervical / Pescoço</title>
                  </circle>

                  <circle
                    cx="36"
                    cy="50"
                    r="7"
                    className={[
                      styles.hotspot,
                      selectedRegion === "ombro_direito"
                        ? styles.hotspotActive
                        : "",
                    ].join(" ")}
                    onClick={() =>
                      setValue("region", "ombro_direito", {
                        shouldValidate: true,
                      })
                    }
                  >
                    <title>Ombro Direito</title>
                  </circle>

                  <circle
                    cx="84"
                    cy="50"
                    r="7"
                    className={[
                      styles.hotspot,
                      selectedRegion === "ombro_esquerdo"
                        ? styles.hotspotActive
                        : "",
                    ].join(" ")}
                    onClick={() =>
                      setValue("region", "ombro_esquerdo", {
                        shouldValidate: true,
                      })
                    }
                  >
                    <title>Ombro Esquerdo</title>
                  </circle>

                  <rect
                    x="48"
                    y="62"
                    width="24"
                    height="14"
                    rx="5"
                    className={[
                      styles.hotspot,
                      selectedRegion === "toracica" ? styles.hotspotActive : "",
                    ].join(" ")}
                    onClick={() =>
                      setValue("region", "toracica", { shouldValidate: true })
                    }
                  >
                    <title>Coluna Torácica</title>
                  </rect>

                  <rect
                    x="46"
                    y="82"
                    width="28"
                    height="16"
                    rx="6"
                    className={[
                      styles.hotspot,
                      selectedRegion === "lombar" ? styles.hotspotActive : "",
                    ].join(" ")}
                    onClick={() =>
                      setValue("region", "lombar", { shouldValidate: true })
                    }
                  >
                    <title>Coluna Lombar</title>
                  </rect>

                  <circle
                    cx="49"
                    cy="152"
                    r="7"
                    className={[
                      styles.hotspot,
                      selectedRegion === "joelho_direito"
                        ? styles.hotspotActive
                        : "",
                    ].join(" ")}
                    onClick={() =>
                      setValue("region", "joelho_direito", {
                        shouldValidate: true,
                      })
                    }
                  >
                    <title>Joelho Direito</title>
                  </circle>

                  <circle
                    cx="71"
                    cy="152"
                    r="7"
                    className={[
                      styles.hotspot,
                      selectedRegion === "joelho_esquerdo"
                        ? styles.hotspotActive
                        : "",
                    ].join(" ")}
                    onClick={() =>
                      setValue("region", "joelho_esquerdo", {
                        shouldValidate: true,
                      })
                    }
                  >
                    <title>Joelho Esquerdo</title>
                  </circle>
                </svg>
                <span className={styles.silhouetteCaption}>
                  Toque nos pontos
                </span>
              </div>

              <div
                className={styles.regionChips}
                role="group"
                aria-label="Região corporal"
              >
                {BODY_REGIONS.map((item) => {
                  const active = selectedRegion === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      className={[
                        styles.regionChip,
                        active ? styles.regionChipActive : "",
                      ].join(" ")}
                      onClick={() =>
                        setValue("region", item.id, { shouldValidate: true })
                      }
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <span className={styles.errorText}>{errors.region?.message}</span>
          </div>

          {/* Escala EVA 0 a 10 */}
          <div className={styles.field}>
            <div className={styles.evaHeader}>
              <span className={styles.label}>
                2. Intensidade da dor (Escala EVA 0–10)
              </span>
              <span className={styles.evaBadge} data-level={severity.level}>
                {selectedIntensity}/10 · {severity.label}
              </span>
            </div>

            <input
              type="hidden"
              {...register("intensity", { valueAsNumber: true })}
            />

            <div
              className={styles.evaGrid}
              role="group"
              aria-label="Intensidade da dor de 0 a 10"
            >
              {Array.from({ length: 11 }, (_, score) => {
                const itemSeverity = getPainSeverity(score);
                const active = selectedIntensity === score;
                return (
                  <button
                    key={score}
                    type="button"
                    aria-pressed={active}
                    data-level={itemSeverity.level}
                    className={[
                      styles.evaButton,
                      active ? styles.evaButtonActive : "",
                    ].join(" ")}
                    onClick={() =>
                      setValue("intensity", score, { shouldValidate: true })
                    }
                  >
                    {score}
                  </button>
                );
              })}
            </div>

            <div className={styles.evaLegend}>
              <span>0 · Sem dor</span>
              <span>5 · Moderada</span>
              <span>10 · Máxima</span>
            </div>
            <span className={styles.errorText}>
              {errors.intensity?.message}
            </span>
          </div>

          {/* Observação opcional */}
          <div className={styles.field}>
            <label className={styles.label} htmlFor="pain-description">
              3. Observações (opcional)
            </label>
            <textarea
              id="pain-description"
              className={styles.textarea}
              placeholder="Ex: Senti fisgada ao levantar da cadeira ou após caminhada de 20 minutos."
              maxLength={2000}
              {...register("description")}
            />
            <span className={styles.errorText}>
              {errors.description?.message}
            </span>
          </div>

          <Button disabled={createMutation.isPending}>
            {createMutation.isPending
              ? "Salvando registro…"
              : "Registrar no diário"}
          </Button>
        </form>
      </section>

      {/* Coluna Direita: Histórico Filtrado */}
      <section className={styles.surface} aria-labelledby="pain-history-title">
        <div className={styles.surfaceHeader}>
          <div>
            <h2 id="pain-history-title">Histórico de registros</h2>
            <p className={styles.subtitle}>
              Seus registros ficam ordenados do mais recente para o mais antigo.
            </p>
          </div>
          <Button
            variant="secondary"
            disabled={invalidPeriod || historyQuery.isFetching}
            onClick={() => void historyQuery.refetch()}
          >
            Atualizar
          </Button>
        </div>

        {/* Filtro por Período */}
        <div className={styles.filtersBar}>
          <div className={styles.filterField}>
            <label htmlFor="filter-start">De</label>
            <input
              id="filter-start"
              type="date"
              aria-invalid={invalidPeriod}
              aria-describedby={invalidPeriod ? "pain-period-error" : undefined}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className={styles.filterField}>
            <label htmlFor="filter-end">Até</label>
            <input
              id="filter-end"
              type="date"
              aria-invalid={invalidPeriod}
              aria-describedby={invalidPeriod ? "pain-period-error" : undefined}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            className={styles.clearBtn}
            disabled={!startDate && !endDate}
            onClick={() => {
              setStartDate("");
              setEndDate("");
            }}
          >
            Limpar
          </Button>
        </div>

        {invalidPeriod ? (
          <p id="pain-period-error" className={styles.errorText} role="alert">
            A data inicial precisa ser anterior ou igual à data final.
          </p>
        ) : historyQuery.isPending ? (
          <CareLoading title="Carregando seu histórico de dor" />
        ) : historyQuery.isError ? (
          <CareError
            error={historyQuery.error}
            retry={() => void historyQuery.refetch()}
            fetching={historyQuery.isFetching}
          />
        ) : records.length === 0 ? (
          <div className={styles.emptyState}>
            <p>
              Nenhum registro de dor encontrado para este filtro. Use o
              formulário ao lado para fazer seu primeiro registro.
            </p>
          </div>
        ) : (
          <>
            <ul className={styles.recordList}>
              {records.map((item) => {
                const itemSeverity = getPainSeverity(item.intensity);
                const isEditing = editing?.id === item.id;
                return (
                  <li key={item.id} className={styles.recordCard}>
                    <div className={styles.recordTop}>
                      <span className={styles.recordRegion}>
                        {formatBodyRegion(item.region)}
                      </span>
                      <span
                        className={styles.recordScore}
                        data-level={itemSeverity.level}
                      >
                        {item.intensity}/10 · {itemSeverity.label}
                      </span>
                    </div>
                    {isEditing && editing ? (
                      <form
                        className={styles.editForm}
                        aria-busy={updateMutation.isPending}
                        onSubmit={(event) => {
                          event.preventDefault();
                          const occurredAt = new Date(
                            editing.values.occurredAtLocal,
                          ).toISOString();
                          updateMutation.mutate({
                            id: item.id,
                            values: {
                              region: editing.values.region,
                              intensity: editing.values.intensity,
                              description: editing.values.description,
                              occurred_at: occurredAt,
                            },
                          });
                        }}
                      >
                        <div className={styles.editFields}>
                          <div className={styles.filterField}>
                            <label htmlFor={`pain-occurred-at-${item.id}`}>
                              Data e horário da ocorrência (horário local)
                            </label>
                            <input
                              id={`pain-occurred-at-${item.id}`}
                              type="datetime-local"
                              step={1}
                              required
                              value={editing.values.occurredAtLocal}
                              disabled={updateMutation.isPending}
                              onChange={(event) =>
                                setEditing({
                                  ...editing,
                                  values: {
                                    ...editing.values,
                                    occurredAtLocal: event.target.value,
                                  },
                                })
                              }
                            />
                          </div>
                          <div className={styles.filterField}>
                            <label htmlFor={`pain-region-${item.id}`}>
                              Região
                            </label>
                            <select
                              id={`pain-region-${item.id}`}
                              value={editing.values.region}
                              disabled={updateMutation.isPending}
                              onChange={(event) =>
                                setEditing({
                                  ...editing,
                                  values: {
                                    ...editing.values,
                                    region: event.target.value,
                                  },
                                })
                              }
                            >
                              {BODY_REGIONS.map((region) => (
                                <option key={region.id} value={region.id}>
                                  {region.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className={styles.filterField}>
                            <label htmlFor={`pain-intensity-${item.id}`}>
                              Intensidade (0–10)
                            </label>
                            <input
                              id={`pain-intensity-${item.id}`}
                              type="number"
                              min={0}
                              max={10}
                              step={1}
                              value={editing.values.intensity}
                              disabled={updateMutation.isPending}
                              onChange={(event) =>
                                setEditing({
                                  ...editing,
                                  values: {
                                    ...editing.values,
                                    intensity: Number(event.target.value),
                                  },
                                })
                              }
                            />
                          </div>
                        </div>
                        <div className={styles.filterField}>
                          <label htmlFor={`pain-description-${item.id}`}>
                            Observações
                          </label>
                          <textarea
                            id={`pain-description-${item.id}`}
                            className={styles.textarea}
                            maxLength={2000}
                            value={editing.values.description ?? ""}
                            disabled={updateMutation.isPending}
                            onChange={(event) =>
                              setEditing({
                                ...editing,
                                values: {
                                  ...editing.values,
                                  description: event.target.value,
                                },
                              })
                            }
                          />
                        </div>
                        <div className={styles.recordActions}>
                          <Button disabled={updateMutation.isPending}>
                            {updateMutation.isPending
                              ? "Salvando…"
                              : "Salvar alterações"}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={updateMutation.isPending}
                            onClick={() => setEditing(null)}
                          >
                            Cancelar
                          </Button>
                        </div>
                      </form>
                    ) : item.description ? (
                      <p className={styles.recordDesc}>{item.description}</p>
                    ) : null}
                    <time className={styles.recordDate} dateTime={item.occurred_at}>
                      {formatRecordTimestamp(item.occurred_at)}
                    </time>
                    {!isEditing && (
                      <div className={styles.recordActions}>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={updateMutation.isPending || deleteMutation.isPending}
                          aria-label={`Editar registro de dor: ${formatBodyRegion(item.region)}`}
                          onClick={() => {
                            updateMutation.reset();
                            deleteMutation.reset();
                            setDeleteConfirmation(null);
                            setEditing({
                              id: item.id,
                              values: {
                                region: item.region,
                                intensity: item.intensity,
                                description: item.description ?? "",
                                occurredAtLocal: formatLocalDateTimeInput(
                                  item.occurred_at,
                                ),
                              },
                            });
                          }}
                        >
                          Editar
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          className={styles.dangerAction}
                          disabled={updateMutation.isPending || deleteMutation.isPending}
                          aria-label={`Excluir registro de dor: ${formatBodyRegion(item.region)}`}
                          onClick={() => {
                            setEditing(null);
                            setDeleteConfirmation(item.id);
                          }}
                        >
                          Excluir
                        </Button>
                      </div>
                    )}
                    {deleteConfirmation === item.id && (
                      <div
                        className={styles.deleteConfirmation}
                        role="group"
                        aria-label="Confirmar exclusão do registro"
                      >
                        <p>Excluir este registro do seu diário?</p>
                        <div className={styles.recordActions}>
                          <Button
                            type="button"
                            variant="secondary"
                            className={styles.dangerAction}
                            disabled={deleteMutation.isPending}
                            onClick={() => deleteMutation.mutate(item.id)}
                          >
                            {deleteMutation.isPending
                              ? "Excluindo…"
                              : "Confirmar exclusão"}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={deleteMutation.isPending}
                            onClick={() => setDeleteConfirmation(null)}
                          >
                            Manter registro
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {historyQuery.hasNextPage && (
              <Button
                variant="secondary"
                className={styles.loadMore}
                disabled={historyQuery.isFetchingNextPage}
                onClick={() => void historyQuery.fetchNextPage()}
              >
                {historyQuery.isFetchingNextPage
                  ? "Carregando…"
                  : "Carregar mais registros"}
              </Button>
            )}
          </>
        )}
      </section>
    </div>
  );
}