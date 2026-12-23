import { Controller, Get, HttpCode, UseGuards } from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Roles } from "../auth/roles.decorator";

/**
 * Tells the web server whether the caller may open staff pages: 204 for an
 * admin or operator, 401 or 403 for anyone else. It returns no data, so it
 * works the same for whichever app serves those pages.
 */
@Controller("admin/access")
export class AdminAccessController {
  @UseGuards(AuthGuard("jwt"))
  @Roles("admin", "operator")
  @HttpCode(204)
  @Get()
  check(): void {}
}
