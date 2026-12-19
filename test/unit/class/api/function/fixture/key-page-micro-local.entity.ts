import { Entity, PrimaryColumn } from "typeorm";

// A key that holds a timestamp without a time zone at the default microsecond precision.
@Entity({ name: "key_page_micro_locals" })
export class KeyPageMicroLocalEntity {
	@PrimaryColumn({ type: "timestamp" })
	public bookedAt!: Date;

	@PrimaryColumn({ type: "uuid" })
	public id!: string;
}
