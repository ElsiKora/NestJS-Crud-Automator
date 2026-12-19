import type { Relation } from "typeorm";

import { Entity, OneToOne, PrimaryColumn } from "typeorm";

import { KeyPageMicroCheckEntity } from "./key-page-micro-check.entity";

// The inverse side of a one-to-one: its join reads the other side's foreign key, so a profile may have no match.
@Entity({ name: "key_page_profiles" })
export class KeyPageProfileEntity {
	@OneToOne(() => KeyPageMicroCheckEntity, (check: KeyPageMicroCheckEntity) => check.profile)
	public check?: Relation<KeyPageMicroCheckEntity>;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;
}
