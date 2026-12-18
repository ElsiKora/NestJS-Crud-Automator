import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsOptional, IsString, MinLength } from "class-validator";

export class RouteDiscriminatorValidatePhoneDto {
	@ApiProperty()
	@IsOptional()
	@IsString()
	public channel?: string;

	@IsString()
	@MinLength(5)
	@Transform(({ value }: { value: unknown }): unknown => {
		if (value === "throw") {
			throw new TypeError("phone transform failed");
		}

		return typeof value === "string" ? value.trim() : value;
	})
	public phone!: string;
}
