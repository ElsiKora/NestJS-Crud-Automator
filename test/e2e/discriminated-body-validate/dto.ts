import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsEmail, IsOptional, IsString, IsUUID, MinLength } from "class-validator";

export class E2eValidateBodyEmailDto {
	@ApiProperty()
	@IsOptional()
	@IsString()
	public channel?: string;

	@IsEmail()
	public email!: string;

	@IsOptional()
	@IsUUID()
	public ownerId?: string;
}

export class E2eValidateBodyPhoneDto {
	@ApiProperty()
	@IsOptional()
	@IsString()
	public channel?: string;

	@IsString()
	@MinLength(5)
	@Transform(({ value }: { value: unknown }): unknown => (typeof value === "string" ? value.trim() : value))
	public phone!: string;
}
