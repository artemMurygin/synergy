/** Запускает шаг с тайм-аутом; abort-сигнал передаётся шагу. */
export async function withTimeout<T>(
    timeoutMs: number,
    run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
        controller.abort();
    }, timeoutMs);
    try {
        return await Promise.race([
            run(controller.signal),
            new Promise<never>((_resolve, reject) => {
                controller.signal.addEventListener(
                    'abort',
                    () => {
                        reject(new Error(`тайм-аут ${String(timeoutMs)} мс`));
                    },
                    { once: true },
                );
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}
