import type { TApiSubscriberFunctionAfterGetManyContext } from "../../../src/index";
import type { Repository } from "typeorm";

import { Injectable } from "@nestjs/common";

import { ApiFunctionSubscriber, ApiFunctionSubscriberBase } from "../../../src/index";

import { E2eCursorExactEntryEntity } from "./entry.entity";

/**
 * Deletes, when armed, rows of a getMany result from the database after the statement read them.
 * The cursor must still come from the values that statement read, with no second read of a deleted row.
 */
@Injectable()
@ApiFunctionSubscriber({ entity: E2eCursorExactEntryEntity })
export class E2eCursorExactEntrySubscriber extends ApiFunctionSubscriberBase<E2eCursorExactEntryEntity> {
	public static deletedIds: Array<string> = [];

	public static deletingIds: ReadonlySet<string> = new Set<string>();

	public async onAfterGetMany(context: TApiSubscriberFunctionAfterGetManyContext<E2eCursorExactEntryEntity>): Promise<Array<E2eCursorExactEntryEntity> | undefined> {
		const repository: Repository<E2eCursorExactEntryEntity> = context.DATA.eventManager ? context.DATA.eventManager.getRepository(E2eCursorExactEntryEntity) : context.DATA.repository;

		for (const row of context.result ?? []) {
			if (E2eCursorExactEntrySubscriber.deletingIds.has(row.id)) {
				await repository.delete({ id: row.id });
				E2eCursorExactEntrySubscriber.deletedIds.push(row.id);
			}
		}

		return context.result;
	}
}
