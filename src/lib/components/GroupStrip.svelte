<script lang="ts">
  import type { GroupView } from '../ui/groupView';

  let { groups }: { groups: GroupView[] } = $props();

  function slotTitle(slot: GroupView['slots'][number]): string {
    if (!slot.revealed) {
      return 'Not revealed';
    }
    return slot.status === 'correct' ? `Correct: ${slot.char}` : `Wrong: ${slot.char}`;
  }
</script>

<div class="group-strip" aria-label="Current and previous code groups">
  {#each groups as group (group.groupIndex)}
    <div class="group" class:current={group.current}>
      <div class="group-head">
        <span class="group-label">{group.current ? 'Now' : 'Prev'}</span>
        <span class="group-number">{group.groupIndex >= 0 ? String(group.groupIndex + 1).padStart(2, '0') : '—'}</span>
      </div>
      <div class="slots">
        {#each group.slots as slot (slot.index)}
          <span
            class="slot {slot.status}"
            role="img"
            aria-label={slotTitle(slot)}
            title={slotTitle(slot)}
          >
            {#if slot.revealed}
              <span class="expected">{slot.char}</span>
            {:else}
              <span class="dot">·</span>
            {/if}
          </span>
        {/each}
      </div>
    </div>
  {/each}
</div>
