import { EngineError } from "@handijitcom/engine-kit";

/** Does the work and answers its refusal; null: it was done. What is no refusal is thrown on. */
const refusalOf = (work: () => void): EngineError | null => {
  try {
    work();
    return null;
  } catch (error) {
    if (error instanceof EngineError) return error;
    throw error;
  }
};

export { refusalOf };
