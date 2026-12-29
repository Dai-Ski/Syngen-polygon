import { useEffect, useRef, useState } from "react";

const DEFAULT_TOTAL_VIEWS = 100;

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export interface WorkflowControlsProps {
  modelUploaded: boolean;
  isRunning: boolean;
  imageCount: number;
  totalViews?: number;
  onStart: (cameraZoom: number, includeAuxiliaryPasses: boolean) => void | Promise<void>;
  onStop: () => void;
}

export default function WorkflowControls({
  modelUploaded,
  isRunning,
  imageCount,
  totalViews = DEFAULT_TOTAL_VIEWS,
  onStart,
  onStop,
}: WorkflowControlsProps) {
  const [isStarting, setIsStarting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [cameraZoom, setCameraZoom] = useState(1);
  const [includeAuxiliaryPasses, setIncludeAuxiliaryPasses] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const runStartTimeRef = useRef<number | null>(null);
  const runStartCountRef = useRef<number>(0);

  useEffect(() => {
    if (!isRunning) {
      runStartTimeRef.current = null;
      return;
    }

    if (runStartTimeRef.current === null) {
      runStartTimeRef.current = Date.now();
      runStartCountRef.current = imageCount;
    }

    const timer = window.setInterval(() => {
      if (runStartTimeRef.current !== null) {
        setElapsedSeconds(Math.floor((Date.now() - runStartTimeRef.current) / 1000));
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isRunning]); // eslint-disable-line react-hooks/exhaustive-deps

  const completedInRun = isRunning
    ? Math.max(0, imageCount - runStartCountRef.current)
    : 0;
  const progressPct = Math.min(
    100,
    Math.round((completedInRun / Math.max(1, totalViews)) * 100)
  );
  const etaSeconds =
    isRunning && completedInRun >= 1 && elapsedSeconds > 0
      ? Math.max(
          0,
          Math.round((elapsedSeconds / completedInRun) * (totalViews - completedInRun))
        )
      : null;

  const handleStart = async () => {
    if (isRunning) return;
    setElapsedSeconds(0);
    setIsStarting(true);
    try {
      await onStart(cameraZoom, includeAuxiliaryPasses);
    } finally {
      setIsStarting(false);
    }
  };

  const handleStop = async () => {
    if (!isRunning) return;
    setIsStopping(true);
    try {
      await onStop();
    } finally {
      setIsStopping(false);
    }
  };

  return (
    <div className="mb-6">
      <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
        Workflow
      </h2>

      <label className="block mb-4">
        <span className="flex items-center justify-between text-sm text-gray-300 mb-2">
          <span>Camera zoom</span>
          <span>{cameraZoom.toFixed(1)}x</span>
        </span>
        <input
          type="range"
          min="0.5"
          max="2"
          step="0.1"
          value={cameraZoom}
          onChange={(event) => setCameraZoom(Number(event.target.value))}
          disabled={isRunning}
          className="w-full accent-blue-500"
        />
        <span className="text-xs text-gray-500">Higher values frame the model closer.</span>
      </label>

      <label className="flex items-start gap-2 text-xs text-gray-400 mb-4">
        <input
          type="checkbox"
          checked={includeAuxiliaryPasses}
          onChange={(event) => setIncludeAuxiliaryPasses(event.target.checked)}
          disabled={isRunning}
          className="mt-0.5 accent-blue-500"
        />
        <span>Also render segmentation masks and depth maps (slower)</span>
      </label>

      <div className="flex gap-3 mb-4">
        <button
          onClick={handleStart}
          disabled={!modelUploaded || isRunning}
          className={`flex-1 px-4 py-2 rounded-lg font-medium text-sm transition-all flex items-center justify-center gap-2 ${
            modelUploaded && !isRunning
              ? "bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
              : "bg-gray-700 text-gray-500 cursor-not-allowed"
          }`}
        >
          {isStarting ? (
            <svg
              className="animate-spin h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
            </svg>
          ) : (
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 3v4M3 7l9 9 9-9"
              />
            </svg>
          )}
          Start Workflow
        </button>

        <button
          onClick={handleStop}
          disabled={!isRunning}
          className={`flex-1 px-4 py-2 rounded-lg font-medium text-sm transition-all flex items-center justify-center gap-2 ${
            isRunning
              ? "bg-red-600 hover:bg-red-700 text-white"
              : "bg-gray-700 text-gray-500 cursor-not-allowed"
          }`}
        >
          {isStopping ? (
            <svg
              className="animate-spin h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
            </svg>
          ) : (
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 12H9m0 0l5-5m-5 5l5 5"
              />
            </svg>
          )}
          Stop
        </button>
      </div>

      <div className="flex items-center gap-2 mb-2">
        <svg
          className="w-4 h-4 text-gray-500"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M4 16s8 4 16 0M4 16v-4a4 4 0 014-4h8a4 4 0 014 4v4"
          />
        </svg>
        <span className="text-2xl font-bold text-white">{imageCount}</span>
        <span className="text-sm text-gray-400">images generated</span>
      </div>

      {isRunning && (
        <div className="mt-3 p-3 rounded-lg bg-gray-800/70 border border-gray-700/80 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-blue-400 font-medium">
              <span className="w-2 h-2 bg-blue-400 rounded-full animate-pulse" />
              Rendering {completedInRun} / {totalViews}
            </span>
            <span className="text-gray-300 font-semibold">{progressPct}%</span>
          </div>

          <div className="w-full h-2 bg-gray-900 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-gray-400">
            <span>Elapsed: {formatDuration(elapsedSeconds)}</span>
            <span>
              {etaSeconds !== null
                ? `ETA: ~${formatDuration(etaSeconds)}`
                : "Calculating ETA..."}
            </span>
          </div>
        </div>
      )}

      {!modelUploaded && (
        <p className="text-xs text-gray-500 mt-2">
          Upload a 3D model to enable workflow
        </p>
      )}
    </div>
  );
}
