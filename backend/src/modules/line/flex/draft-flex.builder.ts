import { FlexDraftBatchData, FlexFormat } from './flex-format';

/**
 * Flex cards for AI care-event drafts: the confirmation card and the confirmed receipt.
 */
export class DraftFlexBuilder extends FlexFormat {
  /**
   * Generates a LINE Flex Message bubble container for a DraftBatch.
   * Redesigned with warm tactile aesthetic, brand green (#3B4B3D), record cards, and editorial hierarchy.
   */
  public static buildDraftConfirmationFlex(
    draft: FlexDraftBatchData,
    miniAppChannelId: string,
  ): Record<string, any> {
    const childName = draft.child_alias || '幼兒';
    const dateStr = this.formatFriendlyDate(draft.created_at);
    const hasMissingFields = draft.items.some(
      (it) => it.missing_fields && it.missing_fields.length > 0,
    );

    const statusBadge = hasMissingFields
      ? { text: '需補填', color: '#A04437', bg: '#FFEBEE', border: '#FFCDD2' }
      : { text: '待確認', color: '#4A463F', bg: '#EFECE4', border: '#E2DDD3' };

    // Record card items
    const recordCards: any[] = [];

    draft.items.forEach((item) => {
      const display = this.getEventTypeDisplay(item.event_type);
      const time = this.formatTime(item.occurred_at);
      const period = this.getDayPeriod(item.occurred_at);
      const details = this.getItemDisplayDetails(item);
      const itemMissing = item.missing_fields && item.missing_fields.length > 0;

      // Event title row with optional tag pill
      const titleRowContents: any[] = [
        {
          type: 'text',
          text: display.label,
          weight: 'bold',
          size: 'sm',
          color: '#1C1A17',
          flex: 0,
        },
      ];

      if (details.tag) {
        titleRowContents.push({
          type: 'box',
          layout: 'vertical',
          backgroundColor: '#F2EFE8',
          borderColor: '#E5E0D5',
          borderWidth: 'light',
          cornerRadius: 'sm',
          paddingStart: 'xs',
          paddingEnd: 'xs',
          paddingTop: 'none',
          paddingBottom: 'none',
          justifyContent: 'center',
          flex: 0,
          contents: [
            {
              type: 'text',
              text: details.tag,
              size: 'xxs',
              color: '#5C564D',
              weight: 'bold',
            },
          ],
        });
      }

      const middleContents: any[] = [
        {
          type: 'box',
          layout: 'horizontal',
          spacing: 'xs',
          alignItems: 'center',
          contents: titleRowContents,
        },
      ];

      if (details.summary) {
        middleContents.push({
          type: 'text',
          text: details.summary,
          size: 'xs',
          color: '#78736A',
          margin: 'xs',
          wrap: true,
        });
      }

      if (itemMissing) {
        middleContents.push({
          type: 'text',
          text: `⚠️ 缺少必填: ${item.missing_fields!.join(', ')}`,
          size: 'xxs',
          color: '#A04437',
          margin: 'xs',
          wrap: true,
        });
      }

      const timeContents: any[] = [
        {
          type: 'text',
          text: time,
          weight: 'bold',
          size: 'xs',
          color: '#1C1A17',
          align: 'end',
        },
      ];

      if (period) {
        timeContents.push({
          type: 'text',
          text: period,
          size: 'xxs',
          color: '#8C867C',
          align: 'end',
        });
      }

      recordCards.push({
        type: 'box',
        layout: 'horizontal',
        backgroundColor: '#FFFFFF',
        borderColor: '#EBE7DF',
        borderWidth: 'light',
        cornerRadius: 'md',
        paddingAll: 'md',
        spacing: 'md',
        alignItems: 'center',
        contents: [
          // Icon box
          {
            type: 'box',
            layout: 'vertical',
            width: '34px',
            height: '34px',
            backgroundColor: '#F5F2EB',
            borderColor: '#E6E2D8',
            borderWidth: 'light',
            cornerRadius: 'md',
            justifyContent: 'center',
            alignItems: 'center',
            flex: 0,
            contents: [
              {
                type: 'text',
                text: display.icon,
                size: 'sm',
                align: 'center',
              },
            ],
          },
          // Middle content
          {
            type: 'box',
            layout: 'vertical',
            flex: 5,
            contents: middleContents,
          },
          // Right time
          {
            type: 'box',
            layout: 'vertical',
            alignItems: 'flex-end',
            justifyContent: 'center',
            flex: 2,
            contents: timeContents,
          },
        ],
      });
    });

    const childQuery = draft.child_id ? `?child_id=${encodeURIComponent(draft.child_id)}` : '';
    const liffUrl = `https://liff.line.me/${miniAppChannelId}/${hasMissingFields ? 'entry' : 'timeline'}${childQuery}`;

    // Status Note (AI Callout banner)
    const calloutBanner = {
      type: 'box',
      layout: 'horizontal',
      backgroundColor: '#F2EFE8',
      borderColor: '#E6E2D8',
      borderWidth: 'light',
      cornerRadius: 'md',
      paddingAll: 'sm',
      spacing: 'xs',
      alignItems: 'center',
      contents: [
        {
          type: 'text',
          text: '✓',
          size: 'xs',
          color: '#3B4B3D',
          weight: 'bold',
          flex: 0,
        },
        {
          type: 'text',
          text: hasMissingFields ? '草稿尚未成為照護紀錄，請改用手動記錄。' : '草稿尚未成為照護紀錄，請核對後確認。',
          size: 'xxs',
          color: '#4A463F',
          wrap: true,
          flex: 1,
        },
      ],
    };

    // Footer actions
    const footerContents: any[] = [];

    // Primary CTA: 確認 N 筆記錄
    if (!hasMissingFields) {
      footerContents.push({
        type: 'button',
        style: 'primary',
        color: '#3B4B3D',
        height: 'sm',
        action: {
          type: 'postback',
          label: `確認 ${draft.items.length} 筆記錄`,
          data: `action=confirm_draft&draft_id=${draft.id}&expected_version=${draft.lock_version}`,
          displayText: '要求確認照護紀錄',
        },
      });
    }

    // Secondary actions row: 查看 / 修改 + 捨棄
    const secondaryButtons: any[] = [
      {
        type: 'button',
        style: hasMissingFields ? 'primary' : 'link',
        color: hasMissingFields ? '#3B4B3D' : '#4A463F',
        height: 'sm',
        action: {
          type: 'uri',
          label: hasMissingFields ? '改用手動記錄' : '查看已保存紀錄',
          uri: liffUrl,
        },
      },
    ];

    if (!hasMissingFields) {
      secondaryButtons.push({
        type: 'button',
        style: 'link',
        color: '#DC2626',
        height: 'sm',
        action: {
          type: 'postback',
          label: '捨棄',
          data: `action=cancel_draft&draft_id=${draft.id}`,
          displayText: '要求捨棄草稿',
        },
      });
    }

    footerContents.push({
      type: 'box',
      layout: 'horizontal',
      spacing: 'sm',
      contents: secondaryButtons,
    });

    const headerBox = {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#FFFFFF',
      paddingAll: 'lg',
      paddingBottom: 'md',
      contents: [
        // Row 1: Brand dot + CARELINK, Status pill
        {
          type: 'box',
          layout: 'horizontal',
          alignItems: 'center',
          contents: [
            {
              type: 'box',
              layout: 'horizontal',
              spacing: 'xs',
              alignItems: 'center',
              flex: 4,
              contents: [
                {
                  type: 'text',
                  text: '● CARELINK',
                  weight: 'bold',
                  size: 'xxs',
                  color: '#3B4B3D',
                },
              ],
            },
            {
              type: 'box',
              layout: 'vertical',
              backgroundColor: statusBadge.bg,
              borderColor: statusBadge.border,
              borderWidth: 'light',
              cornerRadius: 'sm',
              paddingStart: 'md',
              paddingEnd: 'md',
              paddingTop: 'xs',
              paddingBottom: 'xs',
              contents: [
                {
                  type: 'text',
                  text: statusBadge.text,
                  size: 'xxs',
                  color: statusBadge.color,
                  align: 'center',
                  weight: 'bold',
                },
              ],
            },
          ],
        },
        // Row 2: Title & subtitle, Tag
        {
          type: 'box',
          layout: 'horizontal',
          margin: 'sm',
          alignItems: 'center',
          contents: [
            {
              type: 'box',
              layout: 'vertical',
              flex: 5,
              contents: [
                {
                  type: 'text',
                  text: `${childName}的今日照護`,
                  weight: 'bold',
                  size: 'md',
                  color: '#1C1A17',
                },
                {
                  type: 'text',
                  text: `${dateStr} · ${draft.items.length} 筆待確認`,
                  size: 'xs',
                  color: '#78736A',
                  margin: 'xs',
                },
              ],
            },
            {
              type: 'box',
              layout: 'vertical',
              flex: 2,
              alignItems: 'flex-end',
              contents: [
                {
                  type: 'box',
                  layout: 'vertical',
                  backgroundColor: '#F2EFE8',
                  borderColor: '#E6E2D8',
                  borderWidth: 'light',
                  cornerRadius: 'xxl',
                  paddingStart: 'md',
                  paddingEnd: 'md',
                  paddingTop: 'xs',
                  paddingBottom: 'xs',
                  contents: [
                    {
                      type: 'text',
                      text: '幼兒作息',
                      size: 'xxs',
                      color: '#78736A',
                      align: 'center',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    return {
      type: 'bubble',
      size: 'mega',
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: 'none',
        backgroundColor: '#FBF9F5',
        contents: [
          headerBox,
          {
            type: 'separator',
            color: '#E6E2D8',
          },
          {
            type: 'box',
            layout: 'vertical',
            paddingAll: 'md',
            spacing: 'sm',
            contents: [
              ...recordCards,
              calloutBanner,
            ],
          },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'xs',
        paddingAll: 'md',
        backgroundColor: '#FBF9F5',
        contents: footerContents,
      },
      styles: {
        body: {
          backgroundColor: '#FBF9F5',
        },
        footer: {
          backgroundColor: '#FBF9F5',
          separator: true,
          separatorColor: '#EBE7DF',
        },
      },
    };
  }

  /**
   * Generates a LINE Flex Message bubble container for a confirmed CareEvent batch.
   * Redesigned with calm tone, no billing language, and consumer-friendly phrasing.
   */
  public static buildConfirmedSuccessFlex(
    childAlias: string,
    eventCount: number,
    miniAppChannelId: string,
  ): Record<string, any> {
    const liffUrl = `https://liff.line.me/${miniAppChannelId}/timeline`;

    return {
      type: 'bubble',
      size: 'kilo',
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: 'lg',
        backgroundColor: '#FFFFFF',
        contents: [
          {
            type: 'text',
            text: '✓ 已記錄',
            weight: 'bold',
            size: 'md',
            color: '#466B53',
          },
          {
            type: 'text',
            text: `${childAlias}的 ${eventCount} 筆照護紀錄`,
            weight: 'bold',
            size: 'sm',
            color: '#293C32',
            margin: 'sm',
          },
          {
            type: 'text',
            text: '已加入今天的時間軸',
            size: 'xs',
            color: '#56665B',
            margin: 'xs',
          },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: 'md',
        backgroundColor: '#FFFFFF',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#466B53',
            height: 'sm',
            action: {
              type: 'uri',
              label: '查看今天的紀錄',
              uri: liffUrl,
            },
          },
        ],
      },
    };
  }
}
