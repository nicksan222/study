import { createObserveModule } from '@nestjs/observe';

let hooks: ReturnType<typeof createObserveModule> | undefined;

export function studyObserve() {
  const { ObserveModule, ObserveInstrument } = (hooks ??= createObserveModule({
    sourceContext: false
  }));

  return {
    instrument: ObserveInstrument,
    module: ObserveModule.forRoot({
      serviceId: 'study-server',
      forwardLogs: true,
      http: { capture: false, queryParamsObfuscateRegex: /[;?#].*/ },
      outgoing: { llm: false, http: { propagateTraceId: false } }
    })
  };
}
