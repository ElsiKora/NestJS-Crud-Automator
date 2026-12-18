import { ApiControllerGeneratedWrittenPropertiesStorage } from "@class/api/controller/generated/written-properties-storage.class";
import { describe, expect, it } from "vitest";

class TaskEntity {}

class AuditEntity {}

/**
 * Runs a write of the task route that does what the function does with its recorder and then fails, and returns the error it failed with.
 * @param {object} input - Properties the route passes to the function.
 * @param {(input: object) => void} write - What the functions called during the write do.
 * @returns {Promise<unknown>} The error.
 */
async function failWrite(input: object, write: (input: object) => void): Promise<unknown> {
	const failure: Error = new Error("write failed");

	await expect(
		ApiControllerGeneratedWrittenPropertiesStorage.run(input, TaskEntity, async (): Promise<void> => {
			write(input);

			throw failure;
		}),
	).rejects.toBe(failure);

	return failure;
}

describe("ApiControllerGeneratedWrittenPropertiesStorage", () => {
	it("keeps with the failure the properties of the write statement that failed", async () => {
		const error: unknown = await failWrite({ ownerId: "sent" }, (input: object): void => ApiControllerGeneratedWrittenPropertiesStorage.claim(input, TaskEntity)?.({ ownerId: "written" }));

		expect(ApiControllerGeneratedWrittenPropertiesStorage.readFailed(error)).toEqual({ ownerId: "written" });
	});

	it("keeps nothing when the write statement succeeded and a later step, such as an AFTER subscriber, failed", async () => {
		const error: unknown = await failWrite({ ownerId: "sent" }, (input: object): void => {
			const record: ((properties?: object) => void) | undefined = ApiControllerGeneratedWrittenPropertiesStorage.claim(input, TaskEntity);

			record?.({ ownerId: "written" });
			record?.();
		});

		expect(ApiControllerGeneratedWrittenPropertiesStorage.readFailed(error)).toBeUndefined();
	});

	it("copies the recorded properties, so a later change of the object is not what was written", async () => {
		const written: Record<string, unknown> = { ownerId: "written" };
		const error: unknown = await failWrite({ ownerId: "sent" }, (input: object): void => ApiControllerGeneratedWrittenPropertiesStorage.claim(input, TaskEntity)?.(written));
		written.ownerId = "changed";

		expect(ApiControllerGeneratedWrittenPropertiesStorage.readFailed(error)).toEqual({ ownerId: "written" });
	});

	it("lets only the first function of the route's entity with the route's body claim the entry", async () => {
		const error: unknown = await failWrite({ ownerId: "sent" }, (input: object): void => {
			const record: ((properties?: object) => void) | undefined = ApiControllerGeneratedWrittenPropertiesStorage.claim(input, TaskEntity);

			expect(ApiControllerGeneratedWrittenPropertiesStorage.claim(input, TaskEntity)).toBeUndefined();
			record?.({ ownerId: "first" });
		});

		expect(ApiControllerGeneratedWrittenPropertiesStorage.readFailed(error)).toEqual({ ownerId: "first" });
	});

	it("gives the function of another entity called with the route's body, such as an audit row a service writes first, no recorder", async () => {
		const error: unknown = await failWrite({ ownerId: "sent" }, (input: object): void => {
			expect(ApiControllerGeneratedWrittenPropertiesStorage.claim(input, AuditEntity)).toBeUndefined();
			ApiControllerGeneratedWrittenPropertiesStorage.claim(input, TaskEntity)?.({ ownerId: "task" });
		});

		expect(ApiControllerGeneratedWrittenPropertiesStorage.readFailed(error)).toEqual({ ownerId: "task" });
	});

	it("gives a function called with other properties, as a service that rewrites the body does, no recorder", async () => {
		const error: unknown = await failWrite({ ownerId: "sent" }, (): void => {
			expect(ApiControllerGeneratedWrittenPropertiesStorage.claim({ ownerId: "rewritten" }, TaskEntity)).toBeUndefined();
		});

		expect(ApiControllerGeneratedWrittenPropertiesStorage.readFailed(error)).toBeUndefined();
	});

	it("gives a function called outside a generated route no recorder, and a failure nothing recorded", () => {
		expect(ApiControllerGeneratedWrittenPropertiesStorage.claim({ ownerId: "sent" }, TaskEntity)).toBeUndefined();
		expect(ApiControllerGeneratedWrittenPropertiesStorage.readFailed(new Error("write failed"))).toBeUndefined();
		expect(ApiControllerGeneratedWrittenPropertiesStorage.readFailed("write failed")).toBeUndefined();
	});

	it("returns the result of a write that succeeds", async () => {
		await expect(ApiControllerGeneratedWrittenPropertiesStorage.run({}, TaskEntity, async (): Promise<string> => "created")).resolves.toBe("created");
	});
});
