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
      setImageCount(msg.count);
      setGalleryRefresh((prev) => prev + 1);
    }
  }, []);

  useEffect(() => {
    const connect = () => {
      const ws = createWebSocket(
        addLog,
        () => setWsConnected(false),
        () => {
          setWsConnected(false);
          if (!reconnectTimeoutRef.current) {
            reconnectTimeoutRef.current = window.setTimeout(connect, 3000);
          }
        }
      );

      ws.onopen = () => {
        setWsConnected(true);
        reconnectTimeoutRef.current = null;
      };

      wsRef.current = ws;
    };

    connect();

    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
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

  const handleStart = async () => {
    const response = await apiRef.current.startWorkflow();
    console.log("Workflow started:", response.jobId);
  };

  const handleStop = async () => {
    const status = await apiRef.current.getWorkflowStatus();
    if (status.jobId) {
      await apiRef.current.clearImages(status.jobId);
    }
    await apiRef.current.stopWorkflow();
    console.log("Workflow stop requested");
  };

  return (
    <div className="flex h-screen bg-gray-900 text-gray-100 overflow-hidden">
      <div className="flex flex-col w-80 border-r border-gray-800 p-6 overflow-y-auto">
        <h1 className="text-xl font-bold mb-6">SynGen Polygon</h1>

        <UploadSection
          onUploadComplete={handleUploadComplete}
          onModelRemove={handleModelRemove}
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

      <div className="flex-1 p-6 overflow-auto bg-gray-950">
        <ImageGallery key={galleryRefresh} />
      </div>
    </div>
  );
}
