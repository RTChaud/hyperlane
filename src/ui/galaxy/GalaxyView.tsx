import { useEffect, useRef } from 'react';
import { GalaxyRenderer, type Camera, type RenderData } from './renderer';

const cameras = new Map<string, Camera>();

export interface GalaxyHandle {
  fit(): void;
  centerOn(planetId: string, zoomIn?: boolean): void;
  showRoute(aId: string, bId: string): void;
}

/** Interactive galaxy canvas. The camera is remembered per cameraKey. */
export function GalaxyView({
  data,
  onTap,
  cameraKey,
  onReady,
  className,
}: {
  data: RenderData;
  onTap: (planetId: string | null) => void;
  cameraKey: string;
  onReady?: (handle: GalaxyHandle | null) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GalaxyRenderer | null>(null);
  const tapRef = useRef(onTap);
  tapRef.current = onTap;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const r = new GalaxyRenderer(
      canvas,
      {
        onTap: (id) => tapRef.current(id),
        onCameraChange: (cam) => cameras.set(cameraKey, cam),
      },
      cameras.get(cameraKey) ?? null,
    );
    rendererRef.current = r;
    onReady?.({
      fit: () => r.fit(),
      centerOn: (id, zoom) => r.centerOn(id, zoom),
      showRoute: (a, b) => r.showRoute(a, b),
    });
    return () => {
      cameras.set(cameraKey, r.camera());
      r.destroy();
      rendererRef.current = null;
      onReady?.(null);
    };
  }, [cameraKey]);

  useEffect(() => {
    rendererRef.current?.setData(data);
  }, [data]);

  return <canvas ref={canvasRef} className={className ? `galaxy-canvas ${className}` : 'galaxy-canvas'} />;
}

export function forgetCamera(key: string) {
  cameras.delete(key);
}
