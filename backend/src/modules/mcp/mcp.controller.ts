import { Controller, Delete, Get, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import type { McpSurface } from "./mcp.constants";
import { McpService } from "./mcp.service";

/**
 * Two MCP endpoints (#2821): `/mcp` for listeners and their assistants (free
 * tools only) and `/mcp/pro` for producers licensing stems over x402.
 */
@Controller("mcp")
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  @Get()
  getCapabilities(@Req() req: Request, @Res() res: Response) {
    return this.get(req, res, "listener");
  }

  @Post()
  handlePost(@Req() req: Request, @Res() res: Response) {
    return this.mcpService.handlePost(req, res, "listener");
  }

  @Delete()
  handleDelete(@Req() req: Request, @Res() res: Response) {
    return this.mcpService.handleSessionRequest(req, res, "listener");
  }

  @Get("pro")
  getProCapabilities(@Req() req: Request, @Res() res: Response) {
    return this.get(req, res, "pro");
  }

  @Post("pro")
  handleProPost(@Req() req: Request, @Res() res: Response) {
    return this.mcpService.handlePost(req, res, "pro");
  }

  @Delete("pro")
  handleProDelete(@Req() req: Request, @Res() res: Response) {
    return this.mcpService.handleSessionRequest(req, res, "pro");
  }

  private get(req: Request, res: Response, surface: McpSurface) {
    if (req.headers["mcp-session-id"]) {
      return this.mcpService.handleSessionRequest(req, res, surface);
    }
    return res.status(200).json(this.mcpService.getCapabilities(surface));
  }
}
