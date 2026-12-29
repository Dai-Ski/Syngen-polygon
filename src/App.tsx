import { useState, useEffect, useCallback, useRef } from "react";
import UploadSection from "./components/UploadSection";
import WorkflowControls from "./components/WorkflowControls";
import LogsPanel from "./components/LogsPanel";
import ImageGallery from "./components/ImageGallery";
import SceneViewer, { type ModelStats } from "./components/SceneViewer";
import { ApiClient, createWebSocket } from "./api/client";
import type { WSMessage, UploadResponse } from "./types";

type RightTab = "preview" | "gallery";

export default function App() {
  const [uploadedFile, setUploadedFile] = useState<UploadResponse | null>(null);
  const [modelPreviewUrl, setModelPreviewUrl] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<RightTab>("preview");
  const [randomizeTick, setRandomizeTick] = useState(0);
  const [wireframe, setWireframe] = useState(false);
  const [autoCenter, setAutoCenter] = useState(true);
  const [modelStats, setModelStats] = useState<ModelStats | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [imageCount, setImageCount] = useState(0);
  const [logs, setLogs] = useState<WSMessage[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [galleryRefresh, setGalleryRefresh] = useState(0);

  const apiRef = useRef(new ApiClient());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);

  const addLog = useCallback((msg: WSMessage) => {
    setLogs((prev) => {
      const updated = [...prev, msg];
      if (updated.length > 500) {
        updated.shift();
      }
      return updated;
    });

    if (msg.type === "status") {
      setIsRunning(msg.running);
    }
    if (msg.type === "image_generated") {
      setGalleryRefresh((prev) => prev + 1);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    const initialConnectTimeout = window.setTimeout(() => connect(), 0);

    const connect = () => {
      if (disposed) return;
      const ws = createWebSocket(
        addLog,
        () => {
          if (!disposed) setWsConnected(false);
        },
        () => {
          if (disposed) return;
          setWsConnected(false);
          if (reconnectTimeoutRef.current === null) {
            reconnectTimeoutRef.current = window.setTimeout(() => {
              reconnectTimeoutRef.current = null;
              connect();
            }, 3000);
          }
        }
      );

      ws.onopen = () => {
        if (disposed) return;
        setWsConnected(true);
      };

      wsRef.current = ws;
    };

    return () => {
      disposed = true;
      window.clearTimeout(initialConnectTimeout);
      if (reconnectTimeoutRef.current !== null) {
        window.clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [addLog]);

  const fetchInitialCount = useCallback(async () => {
    try {
      const count = await apiRef.current.getImageCount();
      setImageCount(count);
    } catch {
      // Backend not running yet - count stays 0
    }
  }, []);

  const fetchWorkflowStatus = useCallback(async () => {
    try {
      const status = await apiRef.current.getWorkflowStatus();
      setIsRunning(status.running);
    } catch {
      // Backend not running yet - leave state as-is
    }
  }, []);

  useEffect(() => {
    fetchInitialCount();
    fetchWorkflowStatus();
  }, [fetchInitialCount, fetchWorkflowStatus]);

  useEffect(() => {
    return () => {
      if (modelPreviewUrl) {
        URL.revokeObjectURL(modelPreviewUrl);
      }
    };
  }, [modelPreviewUrl]);

  const handleUploadComplete = (info: UploadResponse, localUrl: string) => {
    setUploadedFile(info);
    setModelPreviewUrl(localUrl);
    setRandomizeTick(0);
    setModelStats(null);
    setPreviewError(null);
    setActiveTab("preview");
  };

  const handleModelRemove = () => {
    setUploadedFile(null);
    setModelPreviewUrl(null);
    setModelStats(null);
    setPreviewError(null);
    setRandomizeTick(0);
  };

  const handleStart = async (cameraZoom: number, includeAuxiliaryPasses: boolean) => {
    const response = await apiRef.current.startWorkflow(cameraZoom, includeAuxiliaryPasses);
    console.log("Workflow started:", response.jobId);
  };

  const handleStop = async () => {
    await apiRef.current.stopWorkflow();
    console.log("Workflow stop requested");
  };

  return (
    <div className="flex h-screen bg-gray-900 text-gray-100 overflow-hidden">
      <div className="flex flex-col w-80 border-r border-gray-800 p-6 overflow-y-auto">
        <h1 className="text-xl font-bold mb-6">SynGen Polygon</h1>

        <UploadSection
          onUploadComplete={handleUploadComplete}
          onUploadRemove={handleModelRemove}
        />

        <WorkflowControls
          modelUploaded={uploadedFile !== null}
          isRunning={isRunning}
          imageCount={imageCount}
          onStart={handleStart}
          onStop={handleStop}
        />

        <LogsPanel messages={logs} isConnected={wsConnected} />
      </div>

      <div className="flex-1 flex flex-col p-6 overflow-hidden bg-gray-950">
        <div className="flex items-center justify-between border-b border-gray-800 pb-3 mb-4">
          <div className="flex gap-2">
            <button
              onClick={() => setActiveTab("preview")}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === "preview"
                  ? "bg-blue-600 text-white"
                  : "bg-gray-900 text-gray-400 hover:text-gray-200 hover:bg-gray-800"
              }`}
            >
              3D Preview
            </button>
            <button
              onClick={() => setActiveTab("gallery")}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
                activeTab === "gallery"
                  ? "bg-blue-600 text-white"
                  : "bg-gray-900 text-gray-400 hover:text-gray-200 hover:bg-gray-800"
              }`}
            >
              Latest Images
              <span className="px-1.5 py-0.5 text-xs rounded bg-gray-800 text-gray-300">
                {imageCount}
              </span>
            </button>
          </div>

          {activeTab === "preview" && (
            <div className="flex items-center gap-2 flex-wrap">
              {modelStats && (
                <span className="text-xs text-gray-400 bg-gray-900 border border-gray-800 px-2.5 py-1 rounded-md">
                  {modelStats.dimensions.map((d) => d.toFixed(2)).join(" × ")} units
                  {" · "}
                  {modelStats.triangles.toLocaleString()} tris
                </span>
              )}

              <button
                onClick={() => setAutoCenter((v) => !v)}
                disabled={!modelPreviewUrl}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  autoCenter
                    ? "bg-gray-800 border-blue-500/60 text-blue-300"
                    : "bg-gray-900 border-gray-800 text-gray-400 hover:text-gray-200"
                } disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                Auto-Center
              </button>

              <button
                onClick={() => setWireframe((v) => !v)}
                disabled={!modelPreviewUrl}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                  wireframe
                    ? "bg-gray-800 border-blue-500/60 text-blue-300"
                    : "bg-gray-900 border-gray-800 text-gray-400 hover:text-gray-200"
                } disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                Wireframe
              </button>

              <button
                onClick={() => setRandomizeTick((n) => n + 1)}
                disabled={!modelPreviewUrl}
                className="px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Randomize Pose
              </button>

              <button
                onClick={() => setRandomizeTick(0)}
                disabled={!modelPreviewUrl || randomizeTick === 0}
                className="px-2.5 py-1 rounded-md text-xs font-medium bg-gray-800 hover:bg-gray-700 text-gray-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Reset Pose
              </button>
            </div>
          )}
        </div>

        {activeTab === "preview" ? (
          <div className="flex-1 flex flex-col min-h-0">
            {previewError && (
              <div className="mb-3 px-3 py-2 rounded-lg bg-red-950/60 border border-red-800 text-xs text-red-300">
                Preview error: {previewError}
              </div>
            )}
            <div className="flex-1 min-h-0">
              <SceneViewer
                modelUrl={modelPreviewUrl}
                fileName={uploadedFile?.filename ?? null}
                randomize={randomizeTick}
                wireframe={wireframe}
                autoCenter={autoCenter}
                onModelStats={setModelStats}
                onModelError={setPreviewError}
              />
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-auto">
            <ImageGallery
              key={galleryRefresh}
              onImageCountChange={setImageCount}
              modelId={uploadedFile?.modelId}
              workflowRunning={isRunning}
            />
          </div>
        )}
      </div>
    </div>
  );
}
