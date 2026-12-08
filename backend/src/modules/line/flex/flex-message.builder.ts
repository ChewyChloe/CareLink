import { DraftFlexBuilder } from './draft-flex.builder';
import { FlexFormat } from './flex-format';
import { SupplyFlexBuilder } from './supply-flex.builder';

export { FlexDraftItem, FlexDraftBatchData } from './flex-format';

/**
 * Single entry point for LINE Flex cards. Format helpers are inherited from FlexFormat;
 * card builders live in DraftFlexBuilder and SupplyFlexBuilder.
 */
export class FlexMessageBuilder extends FlexFormat {
  public static buildDraftConfirmationFlex(...args: Parameters<typeof DraftFlexBuilder.buildDraftConfirmationFlex>): ReturnType<typeof DraftFlexBuilder.buildDraftConfirmationFlex> {
    return DraftFlexBuilder.buildDraftConfirmationFlex(...args);
  }

  public static buildConfirmedSuccessFlex(...args: Parameters<typeof DraftFlexBuilder.buildConfirmedSuccessFlex>): ReturnType<typeof DraftFlexBuilder.buildConfirmedSuccessFlex> {
    return DraftFlexBuilder.buildConfirmedSuccessFlex(...args);
  }

  public static buildSupplyDraftConfirmationFlex(...args: Parameters<typeof SupplyFlexBuilder.buildSupplyDraftConfirmationFlex>): ReturnType<typeof SupplyFlexBuilder.buildSupplyDraftConfirmationFlex> {
    return SupplyFlexBuilder.buildSupplyDraftConfirmationFlex(...args);
  }

  public static buildSupplyReminderFlex(...args: Parameters<typeof SupplyFlexBuilder.buildSupplyReminderFlex>): ReturnType<typeof SupplyFlexBuilder.buildSupplyReminderFlex> {
    return SupplyFlexBuilder.buildSupplyReminderFlex(...args);
  }
  public static buildSupplyDoneFlex(...args: Parameters<typeof SupplyFlexBuilder.buildSupplyDoneFlex>): ReturnType<typeof SupplyFlexBuilder.buildSupplyDoneFlex> {
    return SupplyFlexBuilder.buildSupplyDoneFlex(...args);
  }
}
