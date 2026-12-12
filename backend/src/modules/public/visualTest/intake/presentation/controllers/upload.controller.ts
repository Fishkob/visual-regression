import {
  Body,
  Controller,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiExtraModels,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiSecurity,
  ApiTags,
  ApiTooManyRequestsResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import { FileInterceptor } from '@nestjs/platform-express';
import { FileValidationPipe } from '@common/http/pipes/file-validation.pipe';
import { TestKindValidationPipe } from '@common/http/pipes/test-kind-validation.pipe';
import { assertNever } from '@common/utils/assert-never';
import { UploadIntake } from '@public/visualTest/intake/application/upload-intake.service';
import type { TestKind } from '@common/domain/test-kind';
import { TEST_KINDS } from '@common/domain/test-kind';
import {
  BaselineCreatedResultDto,
  ComparisonQueuedResultDto,
  IdenticalResultDto,
  UploadDocumentDto,
} from '@public/visualTest/intake/presentation/dto/upload.dto';
import { ProjectTestNameValidationPipe } from '@common/http/pipes/project-testname-validation.pipe';
import { ProjectNameValidationPipe } from '@common/http/pipes/project-name-validation.pipe';
import { Scope } from '@common/http/api-key-scope.decorator';
import { ProjectScoped } from '@common/http/project-route.decorator';
import type { AnyUploadResult } from '@common/domain/unified-upload-result.type';
import { ComparisonOutcome } from '@common/domain/upload-outcome';
import { RateLimit } from '@internal/rate-limit/rate-limit.decorator';
import { requireActor } from '@common/http/authenticated-principal';
import type { AuthenticatedRequest } from '@common/http/authenticated-request';

@ApiTags('Upload')
@RateLimit('upload')
@ApiExtraModels(
  BaselineCreatedResultDto,
  IdenticalResultDto,
  ComparisonQueuedResultDto,
)
@ProjectScoped()
@Controller('projects/:projectName/tests')
export class UploadController {
  constructor(private readonly uploadIntake: UploadIntake) {}

  @Scope('upload')
  @Post(':testName/upload')
  @UseInterceptors(FileInterceptor('file'))
  @ApiSecurity('apiKeyAuth')
  @ApiOperation({
    summary: 'Upload a file (PNG image or PDF) and compare with the baseline',
  })
  @ApiConsumes('multipart/form-data')
  // The body schema is declared here rather than via `type: UploadDocumentDto`:
  // the DTO is the *validation* owner for the text fields, but `file` is
  // consumed by @UploadedFile and must not be validated as a body property (a
  // class-validator rule on an absent `file` would reject every upload). The
  // explicit schema keeps the contract real — without it the generated SDK
  // models the body as a plain string and cannot send `branch`/`targetBranch`.
  @ApiBody({
    description: 'File and upload parameters',
    schema: {
      type: 'object',
      required: ['file', 'viewport', 'browser', 'environment'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'File to upload (PNG image or PDF)',
        },
        viewport: { type: 'string', example: '1920x1080' },
        browser: { type: 'string', example: 'Chrome' },
        environment: { type: 'string', example: 'staging' },
        branch: {
          type: 'string',
          example: 'feature/checkout-v2',
          description:
            'Branch that produced the upload (defaults to the project default branch)',
        },
        targetBranch: {
          type: 'string',
          example: 'main',
          description:
            'Branch the new branch inherits from (defaults to the project default branch)',
        },
        runKey: {
          type: 'string',
          example: 'ci-12345',
          description: 'Groups this upload with the rest of a CI run',
        },
        commitSha: { type: 'string', example: '9fceb02' },
        commitMessage: {
          type: 'string',
          example: 'feat: add checkout v2',
        },
        ciUrl: {
          type: 'string',
          example: 'https://github.com/org/repo/actions/runs/1',
        },
        pixelDiffThreshold: {
          type: 'integer',
          minimum: 0,
          maximum: 100000,
          example: 25,
          description:
            'Config-as-code pixel tolerance for this variant (applied on baseline creation, can only tighten an existing baseline)',
        },
      },
    },
  })
  @ApiQuery({
    name: 'testKind',
    required: true,
    enum: TEST_KINDS,
    description: 'Kind of test (image or pdf)',
  })
  @ApiOkResponse({
    description: 'Upload result (identical, baseline created, or queued)',
    schema: {
      oneOf: [
        { $ref: getSchemaPath(IdenticalResultDto) },
        { $ref: getSchemaPath(BaselineCreatedResultDto) },
        { $ref: getSchemaPath(ComparisonQueuedResultDto) },
      ],
    },
  })
  @ApiNotFoundResponse({ description: 'Project not found' })
  @ApiBadRequestResponse({ description: 'Invalid file type or upload data' })
  @ApiTooManyRequestsResponse({
    description: 'Per-key upload rate limit exceeded',
  })
  async upload(
    @Param('projectName', ProjectNameValidationPipe) projectName: string,
    @Param('testName', ProjectTestNameValidationPipe) testName: string,
    @Query('testKind', TestKindValidationPipe) testKind: TestKind,
    // eslint-disable-next-line @darraghor/nestjs-typed/uploaded-file-should-be-validated -- size limit set on MulterModule, mime/signature validated in FileValidationPipe
    @UploadedFile(FileValidationPipe)
    file: Express.Multer.File,
    @Body() body: UploadDocumentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const result = await this.uploadIntake.upload(
      {
        projectName,
        testName,
        branch: body.branch,
        targetBranch: body.targetBranch,
        viewport: body.viewport,
        browser: body.browser,
        environment: body.environment,
        file,
        runKey: body.runKey,
        commitSha: body.commitSha,
        commitMessage: body.commitMessage,
        ciUrl: body.ciUrl,
        actor: requireActor(req),
        ...(body.pixelDiffThreshold !== undefined
          ? { pixelDiffThreshold: body.pixelDiffThreshold }
          : {}),
      },
      testKind,
    );
    return this.toDto(result);
  }

  private toDto(
    result: AnyUploadResult,
  ): BaselineCreatedResultDto | IdenticalResultDto | ComparisonQueuedResultDto {
    if (result.status === ComparisonOutcome.IDENTICAL) {
      return plainToInstance(IdenticalResultDto, result, {
        excludeExtraneousValues: true,
      });
    }
    if (result.status === ComparisonOutcome.BASELINE_CREATED) {
      return plainToInstance(BaselineCreatedResultDto, result, {
        excludeExtraneousValues: true,
      });
    }
    if (result.status === ComparisonOutcome.COMPARISON_QUEUED) {
      return plainToInstance(ComparisonQueuedResultDto, result, {
        excludeExtraneousValues: true,
      });
    }
    return assertNever(result);
  }
}
