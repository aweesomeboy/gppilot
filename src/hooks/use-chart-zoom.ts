import { useEffect, useRef, useState } from "react";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { zoomedTimeWindow } from "@/lib/chart-window";

export function useChartZoom(domain: [number, number], resetKey: string) {
  const ref = useRef<HTMLDivElement>(null);
  const behavior = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null);
  const domainRef = useRef(domain);
  domainRef.current = domain;
  const [transform, setTransform] = useState({ k: 1, x: 0 });
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const selection = select<HTMLDivElement, unknown>(element);
    const controller = zoom<HTMLDivElement, unknown>()
      .scaleExtent([1, 48])
      .extent(() => [[60, 0], [Math.max(61, element.clientWidth - 60), element.clientHeight]])
      .translateExtent([[60, 0], [Math.max(61, element.clientWidth - 60), element.clientHeight]])
      .on("zoom", (event) => {
        const { k, x } = event.transform;
        setScale(k);
        setTransform({ k, x });
      });
    behavior.current = controller;
    selection.call(controller).call(controller.transform, zoomIdentity);
    let previousWidth = element.clientWidth;
    const observer = new ResizeObserver(() => {
      controller.translateExtent([[60, 0], [Math.max(61, element.clientWidth - 60), element.clientHeight]]);
      if (element.clientWidth !== previousWidth) {
        previousWidth = element.clientWidth;
        selection.call(controller.transform, zoomIdentity);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      selection.on(".zoom", null);
      behavior.current = null;
    };
  }, [resetKey]);

  const changeZoom = (factor: number) => {
    const element = ref.current;
    const controller = behavior.current;
    if (element && controller) select<HTMLDivElement, unknown>(element).call(controller.scaleBy, factor, [element.clientWidth / 2, element.clientHeight / 2]);
  };
  const reset = () => {
    const element = ref.current;
    const controller = behavior.current;
    if (element && controller) select<HTMLDivElement, unknown>(element).call(controller.transform, zoomIdentity);
  };
  const width = Math.max(1, (ref.current?.clientWidth ?? 121) - 120);
  const view = transform.k === 1 ? domain : zoomedTimeWindow(domainRef.current, transform.k, transform.x + (transform.k - 1) * 60, width);
  return { ref, domain: view, scale, changeZoom, reset };
}