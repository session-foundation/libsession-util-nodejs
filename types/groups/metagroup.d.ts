/// <reference path="../shared.d.ts" />
/// <reference path="./groupmembers.d.ts" />
/// <reference path="./groupinfo.d.ts" />
/// <reference path="./groupkeys.d.ts" />

declare module 'libsession_util_nodejs' {
  export type ConfirmKeysPush = [data: Uint8Array, hash: string, timestampMs: number];

  export type GroupWrapperConstructor = {
    /**
     * The user's ed25519 secret key, length 64.
     */
    userEd25519Secretkey: Uint8Array;
    /**
     *  The group ed25519 pubkey without the 03 prefix, length 32.
     */
    groupEd25519Pubkey: Uint8Array;
    /**
     * The group ed25519 priv key if we have it (len 64). Having this means we have admin rights in the group.
     * This usually comes from the user group wrapper if we have it.
     */
    groupEd25519Secretkey: Uint8Array | null;
    /**
     * The unified dumps (as saved in the db) for this group. i.e. Keys, Members and Info concatenated, see MetaGroupWrapper::metaDump for details.
     */
    metaDumped: Uint8Array | null;
  };

  type MetaGroupWrapper = GroupInfoWrapper &
    GroupMemberWrapper &
    GroupKeysWrapper & {
      // shared actions
      init: (options: GroupWrapperConstructor) => void;
      free: () => void;
      needsPush: () => boolean;
      push: () => {
        groupInfo: PushConfigResult | null;
        groupMember: PushConfigResult | null;
        // groupKeys is very custom, and not an array of Uint8Array
        groupKeys: {
          data: Uint8Array;
          namespace: number;
        } | null;
      };
      /**
       * The current bytes of groupInfo and groupMember whether or not they need pushing, for
       * putting a config back on the swarm after it expired from there.
       *
       * Use `push()` for syncing — this one deliberately ignores `needsPush()`, so using it to
       * sync would send configs that haven't changed. `hashes` still carries the config's
       * obsolete hashes and is still handed over only once, so the caller must issue the delete
       * for them (expect an empty list on a read-only config — a group member — which is normal).
       *
       * groupKeys is absent because it cannot be RE-SERIALISED: groups::Keys has no push(), and
       * pending_config() is non-null only mid-rekey. That is a limit on this method, NOT on keys
       * recovery — a keys message that expired from the swarm CAN be put back, by replaying the
       * retained bytes verbatim via activeKeyMessages(). Absent here so the two mechanisms cannot
       * be confused; a caller wanting keys wants that accessor, not this one.
       */
      pushForRecovery: () => {
        groupInfo: PushConfigResult;
        groupMember: PushConfigResult;
      };
      /**
       * The same hashes as `activeHashes()`, kept separate per sub-config.
       *
       * `activeHashes()` merges all three, which is enough to bump TTLs but not to act on a
       * specific hash: a missing groupInfo/groupMember hash can be re-stored, a missing groupKeys
       * hash can only be replaced by an admin rekey.
       */
      activeHashesByConfig: () => {
        groupInfo: Array<string>;
        groupMember: Array<string>;
        groupKeys: Array<string>;
      };
      /**
       * The raw bytes of the currently active keys messages, keyed by message hash.
       *
       * The counterpart to `activeHashesByConfig().groupKeys`: that names which keys messages are
       * active, this gives their contents, so one that expired from the swarm can be re-stored
       * VERBATIM. That is what lets a member repair a group's keys — a keys message is admin-signed
       * and padded from the group secret key, so it cannot be regenerated, but bytes already held
       * can be pushed back unchanged. The server normally returns the hash the message already
       * had; when it returns a different one, `keysReplaceMessageHash()` records it.
       *
       * ⚠️ May contain FEWER entries than `activeHashesByConfig().groupKeys`, including none: a
       * message loaded before this device retained bytes has a hash but no entry. Treat a missing
       * entry as "cannot recover this one", never as an error.
       */
      activeKeyMessages: () => Record<string, Uint8Array>;
      /**
       * Records the hash the storage server returned when a message from `activeKeyMessages()`
       * was stored again. The server normally returns the hash the message already had, and then
       * nothing changes. When it returns a different one, the library moves the message to the
       * returned hash. The old hash is then no longer active, so it stops being reported missing.
       *
       * Returns true when anything changed, which also means the group needs a dump.
       */
      keysReplaceMessageHash: (storedHash: string, returnedHash: string) => boolean;
      /**
       * Returns the active keys hashes whose message bytes the library has dropped under its
       * retention rules. Their expiry should still be extended, but their messages should not be
       * fetched to get the bytes back, because the library would drop them again.
       */
      keysUnretainedHashes: () => Array<string>;
      needsDump: () => boolean;
      metaDump: () => Uint8Array;
      metaMakeDump: () => Uint8Array;
      metaConfirmPushed: ({
        groupInfo,
        groupMember,
      }: {
        groupInfo: ConfirmPush | null;
        groupMember: ConfirmPush | null;
      }) => void;
      /**
       * @returns how many of the messages handed in were merged. Compare it against what you
       * passed: libSession skips a config message it cannot take and carries on without erroring,
       * so a partial merge is invisible to a caller that only checks for a throw.
       *
       * Note the keys count is optimistic — a keys message is counted even when it turns out not
       * to be encrypted to us, which is not a failure. So this detects a lossy groupInfo or
       * groupMember merge, which is what matters.
       *
       * The merge never rekeys, even when it makes keysNeedsRekey() true. The caller rekeys once
       * the members config it would encrypt to is complete.
       */
      metaMerge: ({
        groupInfo,
        groupKeys,
        groupMember,
      }: {
        groupInfo: Array<MergeSingle> | null;
        groupMember: Array<MergeSingle> | null;
        groupKeys: Array<MergeSingle & { timestampMs: number }> | null;
      }) => number;
    };

  // this just adds an argument of type GroupPubkeyType in front of the parameters of that function
  type AddGroupPkToFunction<T extends (...args: any) => any> = (
    ...args: [GroupPubkeyType, ...Parameters<T>]
  ) => ReturnType<T>;

  export type MetaGroupWrapperActionsCalls = MakeWrapperActionCalls<{
    [key in keyof MetaGroupWrapper]: AddGroupPkToFunction<MetaGroupWrapper[key]>;
  }>;

  export class MetaGroupWrapperNode {
    constructor(options: GroupWrapperConstructor);

    // shared actions
    public needsPush: MetaGroupWrapper['needsPush'];
    public push: MetaGroupWrapper['push'];
    public pushForRecovery: MetaGroupWrapper['pushForRecovery'];
    public needsDump: MetaGroupWrapper['needsDump'];
    public metaDump: MetaGroupWrapper['metaDump'];
    public metaMakeDump: MetaGroupWrapper['metaMakeDump'];
    public metaConfirmPushed: MetaGroupWrapper['metaConfirmPushed'];
    public metaMerge: MetaGroupWrapper['metaMerge'];
    public activeHashes: MetaGroupWrapper['activeHashes'];
    public activeHashesByConfig: MetaGroupWrapper['activeHashesByConfig'];
    public activeKeyMessages: MetaGroupWrapper['activeKeyMessages'];
    public keysReplaceMessageHash: MetaGroupWrapper['keysReplaceMessageHash'];
    public keysUnretainedHashes: MetaGroupWrapper['keysUnretainedHashes'];

    // info
    public infoGet: MetaGroupWrapper['infoGet'];
    public infoSet: MetaGroupWrapper['infoSet'];
    public infoDestroy: MetaGroupWrapper['infoDestroy'];

    // members
    public memberGet: MetaGroupWrapper['memberGet'];
    public memberGetOrConstruct: MetaGroupWrapper['memberGetOrConstruct'];
    public memberConstructAndSet: MetaGroupWrapper['memberConstructAndSet'];
    public memberGetAll: MetaGroupWrapper['memberGetAll'];
    public memberGetAllPendingRemovals: MetaGroupWrapper['memberGetAllPendingRemovals'];
    public memberSetInviteAccepted: MetaGroupWrapper['memberSetInviteAccepted'];
    public memberSetPromoted: MetaGroupWrapper['memberSetPromoted'];
    public memberSetPromotionAccepted: MetaGroupWrapper['memberSetPromotionAccepted'];
    public memberSetPromotionSent: MetaGroupWrapper['memberSetPromotionSent'];
    public memberSetPromotionFailed: MetaGroupWrapper['memberSetPromotionFailed'];
    public memberSetInviteSent: MetaGroupWrapper['memberSetInviteSent'];
    public memberSetInviteNotSent: MetaGroupWrapper['memberSetInviteNotSent'];
    public memberSetInviteFailed: MetaGroupWrapper['memberSetInviteFailed'];
    public memberEraseAndRekey: MetaGroupWrapper['memberEraseAndRekey'];
    public membersMarkPendingRemoval: MetaGroupWrapper['membersMarkPendingRemoval'];
    public memberSetProfileDetails: MetaGroupWrapper['memberSetProfileDetails'];
    public memberResetAllSendingState: MetaGroupWrapper['memberResetAllSendingState'];
    public memberSetSupplement: MetaGroupWrapper['memberSetSupplement'];

    // keys
    public keysNeedsRekey: MetaGroupWrapper['keysNeedsRekey'];
    public keysRekeyPending: MetaGroupWrapper['keysRekeyPending'];
    public keyRekey: MetaGroupWrapper['keyRekey'];
    public loadKeyMessage: MetaGroupWrapper['loadKeyMessage'];
    public keysAdmin: MetaGroupWrapper['keysAdmin'];
    public keyGetCurrentGen: MetaGroupWrapper['keyGetCurrentGen'];
    public encryptMessages: MetaGroupWrapper['encryptMessages'];
    public decryptMessage: MetaGroupWrapper['decryptMessage'];
    public makeSwarmSubAccount: MetaGroupWrapper['makeSwarmSubAccount'];
    public swarmSubaccountSign: MetaGroupWrapper['swarmSubaccountSign'];
  }

  export type MetaGroupActionsType =
    | ['init', GroupWrapperConstructor]

    // shared actions
    | MakeActionCall<MetaGroupWrapper, 'needsPush'>
    | MakeActionCall<MetaGroupWrapper, 'push'>
    | MakeActionCall<MetaGroupWrapper, 'pushForRecovery'>
    | MakeActionCall<MetaGroupWrapper, 'needsDump'>
    | MakeActionCall<MetaGroupWrapper, 'metaDump'>
    | MakeActionCall<MetaGroupWrapper, 'metaMakeDump'>
    | MakeActionCall<MetaGroupWrapper, 'metaConfirmPushed'>
    | MakeActionCall<MetaGroupWrapper, 'metaMerge'>
    | MakeActionCall<MetaGroupWrapper, 'free'>

    // info actions
    | MakeActionCall<MetaGroupWrapper, 'infoGet'>
    | MakeActionCall<MetaGroupWrapper, 'infoSet'>
    | MakeActionCall<MetaGroupWrapper, 'infoDestroy'>

    // member actions
    | MakeActionCall<MetaGroupWrapper, 'memberGet'>
    | MakeActionCall<MetaGroupWrapper, 'memberGetOrConstruct'>
    | MakeActionCall<MetaGroupWrapper, 'memberConstructAndSet'>
    | MakeActionCall<MetaGroupWrapper, 'memberGetAll'>
    | MakeActionCall<MetaGroupWrapper, 'memberGetAllPendingRemovals'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetInviteAccepted'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetPromoted'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetPromotionFailed'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetPromotionSent'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetPromotionAccepted'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetInviteSent'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetInviteNotSent'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetInviteFailed'>
    | MakeActionCall<MetaGroupWrapper, 'memberEraseAndRekey'>
    | MakeActionCall<MetaGroupWrapper, 'membersMarkPendingRemoval'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetProfileDetails'>
    | MakeActionCall<MetaGroupWrapper, 'memberResetAllSendingState'>
    | MakeActionCall<MetaGroupWrapper, 'memberSetSupplement'>

    // keys actions
    | MakeActionCall<MetaGroupWrapper, 'keysNeedsRekey'>
    | MakeActionCall<MetaGroupWrapper, 'keysRekeyPending'>
    | MakeActionCall<MetaGroupWrapper, 'keyRekey'>
    | MakeActionCall<MetaGroupWrapper, 'keyGetAll'>
    | MakeActionCall<MetaGroupWrapper, 'keyGetEncryptionKeyHex'>
    | MakeActionCall<MetaGroupWrapper, 'loadKeyMessage'>
    | MakeActionCall<MetaGroupWrapper, 'keysAdmin'>
    | MakeActionCall<MetaGroupWrapper, 'keyGetCurrentGen'>
    | MakeActionCall<MetaGroupWrapper, 'activeHashes'>
    | MakeActionCall<MetaGroupWrapper, 'activeHashesByConfig'>
    | MakeActionCall<MetaGroupWrapper, 'activeKeyMessages'>
    | MakeActionCall<MetaGroupWrapper, 'keysReplaceMessageHash'>
    | MakeActionCall<MetaGroupWrapper, 'keysUnretainedHashes'>
    | MakeActionCall<MetaGroupWrapper, 'encryptMessages'>
    | MakeActionCall<MetaGroupWrapper, 'decryptMessage'>
    | MakeActionCall<MetaGroupWrapper, 'makeSwarmSubAccount'>
    | MakeActionCall<MetaGroupWrapper, 'swarmSubaccountSign'>
    | MakeActionCall<MetaGroupWrapper, 'generateSupplementKeys'>
    | MakeActionCall<MetaGroupWrapper, 'swarmSubAccountToken'>
    | MakeActionCall<MetaGroupWrapper, 'swarmVerifySubAccount'>
    | MakeActionCall<MetaGroupWrapper, 'loadAdminKeys'>;
}
