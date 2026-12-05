import { Injectable, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { RecordDailyLogViewDto } from './manual-entry.dto';
import { CreateGuardianInstructionDto, GuardianInstructionResponseDto } from './guardian-instruction.dto';
import { CareAccessBase } from './care-access.base';

@Injectable()
export class GuardianInteractionService extends CareAccessBase {
  /**
   * Records that a guardian has viewed the Daily Log for a specific date.
   */
  async recordDailyLogView(
    childId: string,
    userId: string,
    dto: RecordDailyLogViewDto,
  ): Promise<{ viewed: boolean; viewed_at: string }> {
    const grant = await this.assertChildAccess(childId, userId);

    if (grant.role !== 'GUARDIAN' && grant.role !== 'PARENT') {
      throw new ForbiddenException('Only active guardians can record daily log read receipts');
    }

    if (!dto.care_date || !/^\d{4}-\d{2}-\d{2}$/.test(dto.care_date)) {
      throw new BadRequestException('care_date must be in YYYY-MM-DD format');
    }

    const careDate = new Date(`${dto.care_date}T00:00:00+08:00`);
    const now = new Date();

    const view = await this.prisma.dailyLogView.upsert({
      where: {
        user_id_child_id_care_date: {
          user_id: userId,
          child_id: childId,
          care_date: careDate,
        },
      },
      update: {
        viewed_at: now,
      },
      create: {
        user_id: userId,
        child_id: childId,
        care_date: careDate,
        viewed_at: now,
      },
    });

    return {
      viewed: true,
      viewed_at: view.viewed_at.toISOString(),
    };
  }
  /**
   * Creates a guardian instruction for a child.
   * Guardian-only lifecycle method.
   */
  async createGuardianInstruction(
    childId: string,
    userId: string,
    dto: CreateGuardianInstructionDto,
  ): Promise<GuardianInstructionResponseDto> {
    const grant = await this.assertChildAccess(childId, userId);

    if (grant.role !== 'GUARDIAN' && grant.role !== 'PARENT') {
      throw new ForbiddenException('Only active guardians can create instructions');
    }

    if (!dto.content || !dto.content.trim()) {
      throw new BadRequestException('content is required');
    }
    if (dto.content.length > 2000 || (dto.instruction_type && !['MEDICATION', 'COMMENT', 'PICKUP_NOTE'].includes(dto.instruction_type))) throw new BadRequestException('Invalid instruction type or content length');

    const instruction = await this.prisma.$transaction(async (tx) => {
      const created = await tx.guardianInstruction.create({
        data: {
          child_id: childId,
          created_by_guardian_user_id: userId,
          instruction_type: dto.instruction_type || 'MEDICATION',
          content: dto.content.trim(),
        },
      });

      await tx.auditLog.create({
        data: {
          actor_user_id: userId,
          action: 'CREATE_GUARDIAN_INSTRUCTION',
          resource_type: 'guardian_instructions',
          resource_id: created.id,
          resource_version: 1,
          metadata_minimal: {
            child_id: childId,
            instruction_type: dto.instruction_type || 'MEDICATION',
            content_length: dto.content.trim().length,
          },
        },
      });

      return created;
    });

    return {
      id: instruction.id,
      child_id: instruction.child_id,
      created_by_guardian_user_id: instruction.created_by_guardian_user_id,
      author_user_id: instruction.created_by_guardian_user_id,
      instruction_type: instruction.instruction_type,
      content: instruction.content,
      created_at: instruction.created_at.toISOString(),
      revoked_at: instruction.revoked_at ? instruction.revoked_at.toISOString() : null,
    };
  }
  /**
   * Revokes a guardian instruction for a child.
   * Guardian-only lifecycle method.
   */
  async revokeGuardianInstruction(
    childId: string,
    instructionId: string,
    userId: string,
  ): Promise<GuardianInstructionResponseDto> {
    const grant = await this.assertChildAccess(childId, userId);

    if (grant.role !== 'GUARDIAN' && grant.role !== 'PARENT') {
      throw new ForbiddenException('Only active guardians can revoke instructions');
    }

    const existing = await this.prisma.guardianInstruction.findUnique({
      where: { id: instructionId },
    });

    if (!existing || existing.child_id !== childId) {
      throw new NotFoundException('Guardian instruction not found or belongs to another child');
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const rev = await tx.guardianInstruction.update({
        where: { id: instructionId },
        data: { revoked_at: existing.revoked_at || now },
      });

      await tx.auditLog.create({
        data: {
          actor_user_id: userId,
          action: 'REVOKE_GUARDIAN_INSTRUCTION',
          resource_type: 'guardian_instructions',
          resource_id: instructionId,
          metadata_minimal: {
            child_id: childId,
            revoked_at: (existing.revoked_at || now).toISOString(),
          },
        },
      });

      return rev;
    });

    return {
      id: updated.id,
      child_id: updated.child_id,
      created_by_guardian_user_id: updated.created_by_guardian_user_id,
      author_user_id: updated.created_by_guardian_user_id,
      instruction_type: updated.instruction_type,
      content: updated.content,
      created_at: updated.created_at.toISOString(),
      revoked_at: updated.revoked_at ? updated.revoked_at.toISOString() : null,
    };
  }
  /**
   * Retrieves all guardian instructions for a child.
   */
  async getGuardianInstructions(
    childId: string,
    userId: string,
  ): Promise<GuardianInstructionResponseDto[]> {
    await this.assertChildAccess(childId, userId);

    const list = await this.prisma.guardianInstruction.findMany({
      where: { child_id: childId },
      orderBy: { created_at: 'desc' },
    });

    return list.map((item) => ({
      id: item.id,
      child_id: item.child_id,
      created_by_guardian_user_id: item.created_by_guardian_user_id,
      author_user_id: item.created_by_guardian_user_id,
      instruction_type: item.instruction_type,
      content: item.content,
      created_at: item.created_at.toISOString(),
      revoked_at: item.revoked_at ? item.revoked_at.toISOString() : null,
    }));
  }
}
