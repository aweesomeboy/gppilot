import { useEffect, useRef, useState } from "react";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { zoomedTimeWindow } from "@/lib/chart-window";

export function useChartZoom(domain: [number, number], resetKey: string, bounds: [number, number] = domain) {
  const ref = useRef<HTMLDivElement>(null);
  const behavior = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null);
  const domainRef = useRef(domain);
  domainRef.current = domain;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const [width, setWidth] = useState(1);
  const [transform, setTransform] = useState({ k: 1, x: 0 });
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const selection = select<HTMLDivElement, unknown>(element);
    const updateBounds = () => {
      const plotWidth = Math.max(1, element.clientWidth - 120);
      const [start, end] = domainRef.current;
      const span = Math.max(1, end - start);
      controller.translateExtent([[60 + (boundsRef.current[0] - start) / span * plotWidth, 0], [60 + (boundsRef.current[1] - start) / span * plotWidth, element.clientHeight]]);
      setWidth(plotWidth);
    };
    const controller = zoom<HTMLDivElement, unknown>()
      .scaleExtent([1, 48])
      .touchable(() => true)
      .extent(() => [[60, 0], [Math.max(61, element.clientWidth - 60), element.clientHeight]])
      .clickDistance(6)
      .on("zoom", (event) => {
        const { k, x } = event.transform;
        setScale(k);
        setTransform({ k, x });
      });
    behavior.current = controller;
    updateBounds();
    selection.call(controller).call(controller.transform, zoomIdentity);
    let previousWidth = element.clientWidth;
    const observer = new ResizeObserver(() => {
      updateBounds();
      if (element.clientWidth !== previousWidth) {
        const current = selection.property("__zoom");
        const oldWidth = Math.max(1, previousWidth - 120);
        const newWidth = Math.max(1, element.clientWidth - 120);
        previousWidth = element.clientWidth;
        const offset = current.x + (current.k - 1) * 60;
        selection.call(controller.transform, zoomIdentity.translate(offset * newWidth / oldWidth - (current.k - 1) * 60, 0).scale(current.k));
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
  const view = zoomedTimeWindow(domainRef.current, transform.k, transform.x + (transform.k - 1) * 60, width);
  return { ref, domain: view, scale, changeZoom, reset, isTransformed: transform.k !== 1 || Math.abs(transform.x) > 0.5 };
}