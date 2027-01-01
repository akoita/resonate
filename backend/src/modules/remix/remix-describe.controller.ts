import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ReadRemixDescriptionDto } from "./remix-describe.dto";
import { RemixDescribeReader, type RemixDescribeReading } from "./remix-describe-reader";
import type { SignedInRequest } from "../auth/request_user";

/**
 * "Describe it" model reading (#3148). Signed-in listeners only: the model
 * call is budgeted per listener. Neither route touches a project or the
 * database, and the sentence is never stored.
 */
@Controller("remix/describe")
export class RemixDescribeController {
  constructor(private readonly reader: RemixDescribeReader) {}

  /** Whether words the device cannot read would be sent to a model. */
  @UseGuards(AuthGuard("jwt"))
  @Get()
  getReader(): { reader: RemixDescribeReading["reader"] } {
    return { reader: this.reader.reader() };
  }

  @UseGuards(AuthGuard("jwt"))
  @Post()
  @HttpCode(200)
  read(@Req() req: SignedInRequest, @Body() body: ReadRemixDescriptionDto): Promise<RemixDescribeReading> {
    return this.reader.read(body.text, req.user?.userId);
  }
}
