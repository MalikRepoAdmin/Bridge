import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { AlertCircle, FileText, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import {
  AsyncTaskStatus,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Progress,
  cn,
  type AsyncTaskState,
} from "@bridge/ui";
import { uploadCvFile } from "@/lib/api/cv-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT = [".pdf", ".docx"];

function validateFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const hasValidExt = ALLOWED_EXT.some((ext) => lower.endsWith(ext));
  if (!hasValidExt) {
    return "Format berkas tidak didukung. Unggah CV berformat PDF atau DOCX.";
  }
  if (file.size > MAX_BYTES) {
    return "Ukuran berkas melebihi batas maksimal 5 MB.";
  }
  return null;
}

interface CvUploadModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onFallbackManual: () => void;
}

export function CvUploadModal({ open, onOpenChange, onFallbackManual }: CvUploadModalProps) {
  const queryClient = useQueryClient();
  const updateCvData = useMockStore((s) => s.updateCvData);
  const inputRef = useRef<HTMLInputElement>(null);
  const timersRef = useRef<number[]>([]);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [taskState, setTaskState] = useState<AsyncTaskState | null>(null);
  const [progress, setProgress] = useState(0);

  function clearTimers() {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }

  useEffect(() => {
    return () => clearTimers();
  }, []);

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      clearTimers();
      setErrorMsg(null);
      setTaskState(null);
      setProgress(0);
    }
    onOpenChange(nextOpen);
  }

  function pickFile(file: File | undefined) {
    if (!file) return;
    const err = validateFile(file);
    if (err) {
      setErrorMsg(err);
      setSelectedFile(null);
      return;
    }
    setErrorMsg(null);
    setSelectedFile(file);
    setTaskState(null);
    setProgress(0);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    pickFile(e.dataTransfer.files?.[0]);
  }

  async function startUpload(simulateFailure = false) {
    const file =
      selectedFile ??
      (IS_MOCK_MODE
        ? new File(["mock"], "CV_Deco_Akbar_2026.pdf", { type: "application/pdf" })
        : null);

    if (!file) {
      setErrorMsg("Pilih berkas PDF atau DOCX terlebih dahulu.");
      return;
    }

    clearTimers();
    setErrorMsg(null);
    setTaskState("pending");
    setProgress(20);
    updateCvData({ parseStatus: "pending" });

    try {
      await uploadCvFile(file);

      if (!IS_MOCK_MODE) {
        setTaskState("processing");
        setProgress(60);
        void queryClient.invalidateQueries({ queryKey: ["me", "cvs"] });
        void queryClient.invalidateQueries({ queryKey: ["me", "cvs", "raw"] });
        toast.success("CV diterima untuk diproses", {
          description: "Status ekstraksi diperbarui otomatis saat selesai.",
        });
        handleOpenChange(false);
        return;
      }

      // Simulasi progres antrean asinkron: QUEUED -> PROCESSING -> SUCCEEDED / FAILED
      const t1 = window.setTimeout(() => {
        setTaskState("processing");
        setProgress(65);
        updateCvData({ parseStatus: "processing" });
      }, 650);

      const t2 = window.setTimeout(() => {
        if (simulateFailure) {
          setTaskState("failed");
          setProgress(100);
          updateCvData({ parseStatus: "failed" });
          toast.error("Ekstraksi CV gagal", {
            description: "Anda dapat mencoba ulang atau mengisi data lewat Buat CV Manual.",
          });
          return;
        }
        setTaskState("success");
        setProgress(100);
        updateCvData({ fileName: file.name, parseStatus: "success", isManualBlankDraft: false });
        toast.success("Ekstraksi CV berhasil", {
          description: `${file.name} siap ditinjau sebelum disinkronkan ke profil.`,
        });
        const t3 = window.setTimeout(() => handleOpenChange(false), 550);
        timersRef.current.push(t3);
      }, 1500);

      timersRef.current.push(t1, t2);
    } catch (err) {
      setTaskState("failed");
      if (IS_MOCK_MODE) {
        updateCvData({ parseStatus: "failed" });
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Gagal mengunggah berkas CV. Periksa koneksi lalu coba lagi.",
      );
    }
  }

  const isRunning = taskState === "pending" || taskState === "processing";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Unggah Berkas CV</DialogTitle>
          <DialogDescription>
            Mendukung format PDF dan DOCX hingga 5 MB. Hasil ekstraksi tidak langsung menimpa
            profil sebelum Anda menyetujuinya.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={cn(
              "flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed px-5 py-8 text-center transition-colors",
              dragging
                ? "border-primary bg-primary-soft/60"
                : "border-border-strong bg-background hover:border-primary/60",
            )}
          >
            <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-card text-text-secondary">
              <Upload className="size-5" strokeWidth={1.5} aria-hidden />
            </div>
            <div className="flex flex-col gap-0.5">
              <p className="text-sm font-medium text-foreground">
                Tarik &amp; letakkan berkas CV di sini
              </p>
              <p className="text-xs text-muted-foreground">PDF atau DOCX · Maksimal 5 MB</p>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isRunning}
              onClick={() => inputRef.current?.click()}
            >
              Pilih Berkas
            </Button>
          </div>

          {selectedFile ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-primary" strokeWidth={1.5} aria-hidden />
                <span className="truncate font-medium text-foreground">{selectedFile.name}</span>
              </div>
              <span className="shrink-0 font-sans text-muted-foreground tabular-nums">
                {(selectedFile.size / 1024).toFixed(0)} KB
              </span>
            </div>
          ) : null}

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs text-destructive-text"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {taskState ? (
            <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-background p-4">
              <div className="flex items-center justify-between gap-2">
                <AsyncTaskStatus
                  status={taskState}
                  label={
                    taskState === "pending"
                      ? "Dalam antrean ekstraksi…"
                      : taskState === "processing"
                        ? "Mengekstrak struktur & klaim…"
                        : taskState === "success"
                          ? "Ekstraksi selesai"
                          : "Ekstraksi gagal"
                  }
                />
                <span className="font-sans text-xs text-muted-foreground tabular-nums">
                  {progress}%
                </span>
              </div>
              <Progress value={progress} />

              {taskState === "failed" ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void startUpload(false)}
                  >
                    <RotateCcw data-icon="inline-start" strokeWidth={1.5} />
                    Coba Lagi
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ai"
                    onClick={() => {
                      handleOpenChange(false);
                      onFallbackManual();
                    }}
                  >
                    Buat CV Manual
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex-wrap justify-between gap-2 sm:justify-between">
          <div className="flex items-center gap-1">
            {!isRunning ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs text-primary"
                onClick={() => {
                  handleOpenChange(false);
                  onFallbackManual();
                }}
              >
                Buat CV Manual tanpa unggah
              </Button>
            ) : null}
            {IS_MOCK_MODE && !isRunning ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs text-muted-foreground"
                onClick={() => void startUpload(true)}
              >
                Simulasi Gagal
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={isRunning}
              onClick={() => handleOpenChange(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="ai"
              disabled={isRunning}
              onClick={() => void startUpload(false)}
            >
              {isRunning ? "Memproses…" : "Mulai Ekstraksi"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
