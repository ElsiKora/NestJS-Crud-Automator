import { FlushAutoDtoContextExecutions, QueueAutoDtoContextExecution } from "@utility/auto-dto-context-queue.utility";
import { describe, expect, it, vi } from "vitest";

describe("auto DTO context queue", () => {
	it("runs every queued handler once, then throws the first error one threw", () => {
		const target = {};
		const first = vi.fn();
		const second = vi.fn(() => {
			throw new Error("second refused");
		});
		const third = vi.fn(() => {
			throw new Error("third refused");
		});
		const fourth = vi.fn();

		QueueAutoDtoContextExecution(target, first);
		QueueAutoDtoContextExecution(target, second);
		QueueAutoDtoContextExecution(target, third);
		QueueAutoDtoContextExecution(target, fourth);

		expect(() => FlushAutoDtoContextExecutions(target)).toThrow("second refused");
		expect(first).toHaveBeenCalledTimes(1);
		expect(second).toHaveBeenCalledTimes(1);
		expect(third).toHaveBeenCalledTimes(1);
		expect(fourth).toHaveBeenCalledTimes(1);
		expect(() => FlushAutoDtoContextExecutions(target)).not.toThrow();
		expect(second).toHaveBeenCalledTimes(1);
	});

	it("flushes handlers that do not throw without an error", () => {
		const target = {};
		const handler = vi.fn();

		QueueAutoDtoContextExecution(target, handler);

		expect(() => FlushAutoDtoContextExecutions(target)).not.toThrow();
		expect(handler).toHaveBeenCalledTimes(1);
	});

	it("ignores invalid targets or handlers", () => {
		expect(() => QueueAutoDtoContextExecution(undefined as unknown as object, () => undefined)).not.toThrow();
		expect(() => QueueAutoDtoContextExecution({}, undefined as unknown as () => void)).not.toThrow();
		expect(() => FlushAutoDtoContextExecutions({})).not.toThrow();
	});
});
