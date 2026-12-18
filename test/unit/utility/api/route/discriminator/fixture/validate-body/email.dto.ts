import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsOptional, IsString, IsUUID } from "class-validator";

export class RouteDiscriminatorValidateEmailDto {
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
