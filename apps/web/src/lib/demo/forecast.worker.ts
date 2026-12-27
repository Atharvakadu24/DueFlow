import { runSyntheticDemoScenario, type DemoScenarioParams } from "./synthetic-demo";

export interface DemoWorkerRequest {
  readonly requestId: number;
  readonly params: DemoScenarioParams;
}

export interface DemoWorkerResponse {
  readonly requestId: number;
  readonly output: ReturnType<typeof runSyntheticDemoScenario>;
}

self.addEventListener("message", (event: MessageEvent<DemoWorkerRequest>) => {
  const { requestId, params } = event.data;
  const output = runSyntheticDemoScenario(params);
  const response: DemoWorkerResponse = { requestId, output };
  self.postMessage(response);
});
