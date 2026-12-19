import type { Relation } from "typeorm";

import { Column, Entity, JoinColumn, ManyToOne, OneToOne, PrimaryColumn } from "typeorm";

import { KeyPageAccountEntity } from "./key-page-account.entity";
import { KeyPageAgentEntity } from "./key-page-agent.entity";
import { KeyPageArchiveEntity } from "./key-page-archive.entity";
import { KeyPageProfileEntity } from "./key-page-profile.entity";

// A microsecond-key ledger whose required references each break, or meet, one condition of an inner join that cannot drop a row.
@Entity({ name: "key_page_micro_checks" })
export class KeyPageMicroCheckEntity {
	// Required, backed by a foreign key checked at once: it cannot drop a row.
	@JoinColumn({ name: "accountId" })
	@ManyToOne(() => KeyPageAccountEntity, { nullable: false })
	public account!: Relation<KeyPageAccountEntity>;

	@JoinColumn({ name: "agentId" })
	@ManyToOne(() => KeyPageAgentEntity, { nullable: false })
	public agent!: Relation<KeyPageAgentEntity>;

	@JoinColumn({ name: "archiveId" })
	@ManyToOne(() => KeyPageArchiveEntity, { nullable: false })
	public archive!: Relation<KeyPageArchiveEntity>;

	@PrimaryColumn({ type: "timestamptz" })
	public createdAt!: Date;

	@JoinColumn({ name: "deferredAccountId" })
	@ManyToOne(() => KeyPageAccountEntity, { deferrable: "INITIALLY DEFERRED", nullable: false })
	public deferredAccount!: Relation<KeyPageAccountEntity>;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;

	@JoinColumn({ name: "looseAccountId" })
	@ManyToOne(() => KeyPageAccountEntity, { createForeignKeyConstraints: false, nullable: false })
	public looseAccount!: Relation<KeyPageAccountEntity>;

	@JoinColumn({ name: "nullableColumnAccountId" })
	@ManyToOne(() => KeyPageAccountEntity, { nullable: false })
	public nullableColumnAccount!: Relation<KeyPageAccountEntity>;

	// The column itself allows null, whatever the relation declares.
	@Column({ nullable: true, type: "uuid" })
	public nullableColumnAccountId!: null | string;

	@JoinColumn({ name: "profileId" })
	@OneToOne(() => KeyPageProfileEntity, (profile: KeyPageProfileEntity) => profile.check, { nullable: false })
	public profile!: Relation<KeyPageProfileEntity>;
}
