import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength } from "class-validator";

/** What a support request is about (#2667). */
export const SUPPORT_TOPICS = ["account", "uploads", "payments", "listening", "rights", "other"] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

/** Where an operator is with a request. */
export const SUPPORT_STATUSES = ["new", "answered", "closed"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const SUPPORT_MESSAGE_MIN = 10;
export const SUPPORT_MESSAGE_MAX = 4000;
export const SUPPORT_EMAIL_MAX = 254;

/**
 * Body of `POST /support/requests` (#2667). Open to signed-out visitors, who
 * may leave an email so we can answer. `website` is a honeypot the web form
 * hides from people: a value there means a bot, and nothing is stored.
 */
export class CreateSupportRequestDto {
  @IsIn(SUPPORT_TOPICS)
  topic!: SupportTopic;

  @IsString()
  @MaxLength(SUPPORT_MESSAGE_MAX)
  message!: string;

  @IsOptional()
  @IsEmail({}, { message: "email must be an email address" })
  @MaxLength(SUPPORT_EMAIL_MAX)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  website?: string;
}

/** What a queue entry is: a message to answer, or "Tell us" feedback (#3034). */
export const SUPPORT_KINDS = ["request", "feedback"] as const;
export type SupportKind = (typeof SUPPORT_KINDS)[number];

export const FEEDBACK_FEELINGS = ["love", "confusing", "broken"] as const;
export type FeedbackFeeling = (typeof FEEDBACK_FEELINGS)[number];

/** The two moments the app asks at; absent when the person started it. */
export const FEEDBACK_MOMENTS = ["dj_session", "release_live"] as const;
export type FeedbackMoment = (typeof FEEDBACK_MOMENTS)[number];

export const FEEDBACK_MESSAGE_MAX = 1000;
/**
 * A page as a route, such as `/release/[id]`: no query, and no long or numeric
 * segment that could name a release, a track or a person. The web app sends
 * routes; this refuses anything else.
 */
export const FEEDBACK_PAGE_PATTERN = /^(?:\/|(?:\/(?:[a-z][a-z-]{0,39}|\[[A-Za-z]{1,40}\]))+)$/;

/**
 * Body of `POST /support/feedback` (#3034), a multipart form: the picture, when
 * the person adds one, is the `screenshot` file.
 */
export class CreateFeedbackDto {
  @IsIn(FEEDBACK_FEELINGS)
  feeling!: FeedbackFeeling;

  @IsOptional()
  @IsString()
  @MaxLength(FEEDBACK_MESSAGE_MAX)
  message?: string;

  @IsString()
  @MaxLength(200)
  @Matches(FEEDBACK_PAGE_PATTERN, { message: "page must be a page route" })
  page!: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9._-]{1,64}$/, { message: "appVersion must be a build name" })
  appVersion?: string;

  @IsOptional()
  @IsIn(FEEDBACK_MOMENTS)
  moment?: FeedbackMoment;
}

/** Body of `PATCH /admin/support/requests/:id`. */
export class UpdateSupportRequestDto {
  @IsIn(SUPPORT_STATUSES)
  status!: SupportStatus;
}
