// The globals that page code reads inside page.evaluate: Chart.js's registry, and the
// DataTransfer a drag test keeps between dragover and drop.
type XY = { x: number; y: number };

type ChartPoint = XY & { getProps(props: string[], final: boolean): XY };

type ChartInstance = {
  config: { type: string };
  scales: { y: { min: number; max: number } };
  getDatasetMeta(index: number): { data: ChartPoint[] };
};

declare global {
  interface Window {
    Chart: { getChart(canvas: Element): ChartInstance | undefined };
    __dt?: DataTransfer;
  }
}

export {};
