// ─────────────────────────────────────────────────────────────
// Community Hub — Open Membership, Invite Code Shortcut,
// Feed, Structured Rides-Needed Board, 1h Leaderboard & Vouching
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useThemeStore } from '@/store/themeStore';
import { useAuthStore } from '@/store/authStore';
import { AppButton } from '@/components/AppButton';
import { PlaceSearch } from '@/components/PlaceSearch';
import {
  communitiesApi,
  Community,
  CommunityPost,
  CommunityRideNeeded,
  LeaderboardEntry,
  CommunityMember,
  GeoResult,
} from '@/services/api';

type InnerTab = 'feed' | 'needs' | 'leaderboard' | 'members';

const CATEGORY_META: Record<string, { icon: string; label: string }> = {
  college: { icon: '🎓', label: 'College' },
  workplace: { icon: '🏢', label: 'Workplace' },
  neighborhood: { icon: '🏘️', label: 'Area' },
  general: { icon: '🤝', label: 'Commuter' },
};

export default function CommunityScreen() {
  const router = useRouter();
  const { theme } = useThemeStore();
  const { user } = useAuthStore();
  const c = theme.colors;

  const [communities, setCommunities] = useState<Community[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [innerTab, setInnerTab] = useState<InnerTab>('feed');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [browsingAll, setBrowsingAll] = useState(false);

  // Active community inner data
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [ridesNeeded, setRidesNeeded] = useState<CommunityRideNeeded[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [members, setMembers] = useState<CommunityMember[]>([]);
  const [tabLoading, setTabLoading] = useState(false);

  // Action modals
  const [showCodeModal, setShowCodeModal] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState('');

  const [showRequestModal, setShowRequestModal] = useState(false);
  const [reqName, setReqName] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqCategory, setReqCategory] = useState<'college' | 'workplace' | 'neighborhood' | 'general'>('college');
  const [reqCity, setReqCity] = useState('Pune');

  const [showPostModal, setShowPostModal] = useState(false);
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');

  const [showNeedModal, setShowNeedModal] = useState(false);
  const [needOrigin, setNeedOrigin] = useState<GeoResult | null>(null);
  const [needDest, setNeedDest] = useState<GeoResult | null>(null);
  const [needSeats, setNeedSeats] = useState(1);
  const [needHoursAhead, setNeedHoursAhead] = useState(2);
  const [needNotes, setNeedNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadCommunities = useCallback(async () => {
    try {
      const list = await communitiesApi.list();
      setCommunities(list);
      const joined = list.filter((item) => item.is_member && item.status === 'approved');
      setSelectedId((prev) => {
        if (prev && list.some((x) => x.id === prev && x.is_member)) return prev;
        return joined[0]?.id ?? null;
      });
    } catch {
      // ignore initial error if offline
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadCommunities();
  }, [loadCommunities]);

  const joinedApproved = communities.filter((cm) => cm.is_member && cm.status === 'approved');
  const myPending = communities.filter((cm) => cm.status === 'pending' && cm.created_by === user?.id);
  const discoverable = communities.filter((cm) => !cm.is_member && cm.status === 'approved');
  const activeCommunity = communities.find((cm) => cm.id === selectedId) ?? joinedApproved[0] ?? null;

  const loadActiveData = useCallback(async (commId: string, tab: InnerTab) => {
    setTabLoading(true);
    try {
      if (tab === 'feed') {
        setPosts(await communitiesApi.feed(commId));
      } else if (tab === 'needs') {
        setRidesNeeded(await communitiesApi.ridesNeeded(commId));
      } else if (tab === 'leaderboard') {
        setLeaderboard(await communitiesApi.leaderboard(commId));
      } else if (tab === 'members') {
        setMembers(await communitiesApi.members(commId));
      }
    } catch {
      // ignore
    } finally {
      setTabLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeCommunity && activeCommunity.is_member && activeCommunity.status === 'approved' && !browsingAll) {
      void loadActiveData(activeCommunity.id, innerTab);
    }
  }, [activeCommunity?.id, activeCommunity?.is_member, activeCommunity?.status, innerTab, browsingAll, loadActiveData]);

  const handleJoin = async (community: Community) => {
    setSubmitting(true);
    try {
      const joined = await communitiesApi.join(community.id);
      await loadCommunities();
      setSelectedId(joined.id);
      setBrowsingAll(false);
      Alert.alert('Joined Community!', `Welcome to ${joined.name}.`);
    } catch (e) {
      Alert.alert('Could not join', e instanceof Error ? e.message : 'Try again');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinByCode = async () => {
    if (!inviteCodeInput.trim()) return;
    setSubmitting(true);
    try {
      const joined = await communitiesApi.joinByCode(inviteCodeInput.trim());
      setShowCodeModal(false);
      setInviteCodeInput('');
      await loadCommunities();
      setSelectedId(joined.id);
      setBrowsingAll(false);
      Alert.alert('Welcome!', `You joined ${joined.name}.`);
    } catch (e) {
      Alert.alert('Invalid Code', e instanceof Error ? e.message : 'Community code not found');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLeave = (community: Community) => {
    Alert.alert(
      `Leave ${community.name}?`,
      'You can rejoin anytime in one tap.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            try {
              await communitiesApi.leave(community.id);
              await loadCommunities();
            } catch (e) {
              Alert.alert('Error', e instanceof Error ? e.message : 'Could not leave');
            }
          },
        },
      ],
    );
  };

  const handleRequestCommunity = async () => {
    if (reqName.trim().length < 3) {
      Alert.alert('Name too short', 'Please enter at least 3 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await communitiesApi.requestNew({
        name: reqName.trim(),
        description: reqDesc.trim() || undefined,
        category: reqCategory,
        city: reqCity.trim() || 'Pune',
      });
      setShowRequestModal(false);
      setReqName('');
      setReqDesc('');
      await loadCommunities();
      Alert.alert('Submitted for Review', 'An admin will review and activate your community shortly.');
    } catch (e) {
      Alert.alert('Request Failed', e instanceof Error ? e.message : 'Try again');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePost = async () => {
    if (!activeCommunity || !postBody.trim()) return;
    setSubmitting(true);
    try {
      await communitiesApi.createPost(activeCommunity.id, {
        title: postTitle.trim() || undefined,
        body: postBody.trim(),
      });
      setShowPostModal(false);
      setPostTitle('');
      setPostBody('');
      void loadActiveData(activeCommunity.id, 'feed');
    } catch (e) {
      Alert.alert('Could not post', e instanceof Error ? e.message : 'Try again');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateNeed = async () => {
    if (!activeCommunity || !needOrigin || !needDest) {
      Alert.alert('Select route', 'Please choose both pickup and drop-off points.');
      return;
    }
    setSubmitting(true);
    try {
      const departAt = new Date(Date.now() + needHoursAhead * 3600_000).toISOString();
      await communitiesApi.createRideNeeded(activeCommunity.id, {
        origin_label: needOrigin.label,
        origin_lat: needOrigin.lat,
        origin_lng: needOrigin.lng,
        dest_label: needDest.label,
        dest_lat: needDest.lat,
        dest_lng: needDest.lng,
        depart_at: departAt,
        seats_needed: needSeats,
        notes: needNotes.trim() || undefined,
      });
      setShowNeedModal(false);
      setNeedOrigin(null);
      setNeedDest(null);
      setNeedNotes('');
      void loadActiveData(activeCommunity.id, 'needs');
    } catch (e) {
      Alert.alert('Failed', e instanceof Error ? e.message : 'Could not post ride request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVouch = async (targetUserId: string, name: string) => {
    if (!activeCommunity) return;
    try {
      await communitiesApi.vouch(activeCommunity.id, targetUserId);
      Alert.alert('Peer Vouch Recorded', `${name} now shows a Verified Peer badge in this community.`);
      void loadActiveData(activeCommunity.id, 'members');
    } catch (e) {
      Alert.alert('Cannot vouch', e instanceof Error ? e.message : 'Try again');
    }
  };

  const handleOfferRideForNeed = (need: CommunityRideNeeded) => {
    router.push({
      pathname: '/post-trip',
      params: {
        originLabel: need.origin_label,
        originLat: String(need.origin_lat),
        originLng: String(need.origin_lng),
        destLabel: need.dest_label,
        destLat: String(need.dest_lat),
        destLng: String(need.dest_lng),
        communityId: need.community_id,
      },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.background }]} edges={['top']}>
      {/* Top Bar */}
      <View style={[styles.topBar, { borderBottomColor: c.border }]}>
        <View style={styles.topTitleWrap}>
          <Text style={[styles.pageTitle, { color: c.text }]}>Commuter Circles</Text>
          <Text style={[styles.pageSub, { color: c.textSecondary }]}>
            Open campus, tech park & area ride communities
          </Text>
        </View>
        <View style={styles.topActions}>
          <TouchableOpacity
            style={[styles.iconChip, { backgroundColor: c.surface, borderColor: c.border }]}
            onPress={() => setShowCodeModal(true)}
          >
            <Text style={[styles.iconChipText, { color: c.text }]}># Code</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.iconChip, { backgroundColor: c.accentMuted, borderColor: c.accent }]}
            onPress={() => setShowRequestModal(true)}
          >
            <Text style={[styles.iconChipText, { color: c.accent }]}>+ New</Text>
          </TouchableOpacity>
        </View>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={c.accent} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadCommunities();
              }}
              tintColor={c.accent}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          {/* Carpool Buddy Pools Shortcut */}
          <TouchableOpacity
            style={[styles.poolShortcutCard, { backgroundColor: c.surface, borderColor: c.border }]}
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            onPress={() => router.push('/pools' as any)}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.postAuthor, { color: c.text }]}>🚘 Buddy Carpool Pools & Turn Tally</Text>
              <Text style={[styles.postTime, { color: c.textSecondary }]}>
                Rotate driving turns with hostel or office friends · ₹0 handled in app
              </Text>
            </View>
            <Text style={{ color: c.accent, fontWeight: '800', fontSize: 13 }}>Open →</Text>
          </TouchableOpacity>

          {/* Pending Community Requests */}
          {myPending.map((pend) => (
            <View
              key={pend.id}
              style={[styles.pendingCard, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}
            >
              <Text style={styles.pendingTitle}>⏳ Pending Approval: {pend.name}</Text>
              <Text style={styles.pendingSub}>
                An admin will activate this community soon. Invite code after approval: {pend.invite_code}
              </Text>
            </View>
          ))}

          {/* Joined Community Switcher */}
          {joinedApproved.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.switcherRow}>
              {joinedApproved.map((cm) => {
                const selected = !browsingAll && activeCommunity?.id === cm.id;
                const cat = CATEGORY_META[cm.category] ?? CATEGORY_META.general!;
                return (
                  <TouchableOpacity
                    key={cm.id}
                    style={[
                      styles.commPill,
                      {
                        backgroundColor: selected ? c.accent : c.surface,
                        borderColor: selected ? c.accent : c.border,
                      },
                    ]}
                    onPress={() => {
                      setSelectedId(cm.id);
                      setBrowsingAll(false);
                    }}
                  >
                    <Text style={[styles.commPillText, { color: selected ? '#fff' : c.text }]}>
                      {cat.icon} {cm.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={[
                  styles.commPill,
                  {
                    backgroundColor: browsingAll ? c.primary : c.surface,
                    borderColor: browsingAll ? c.primary : c.border,
                  },
                ]}
                onPress={() => setBrowsingAll((v) => !v)}
              >
                <Text style={[styles.commPillText, { color: browsingAll ? '#fff' : c.textSecondary }]}>
                  🌐 Explore ({discoverable.length})
                </Text>
              </TouchableOpacity>
            </ScrollView>
          )}

          {/* Active Community View */}
          {activeCommunity && !browsingAll && joinedApproved.length > 0 ? (
            <>
              <View style={[styles.heroCard, { backgroundColor: c.surface, borderColor: c.border }]}>
                <View style={styles.heroTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.heroTitle, { color: c.text }]}>
                      {(CATEGORY_META[activeCommunity.category] ?? CATEGORY_META.general!).icon}{' '}
                      {activeCommunity.name}
                    </Text>
                    <Text style={[styles.heroMeta, { color: c.textSecondary }]}>
                      {activeCommunity.city} · {activeCommunity.member_count} members · Code:{' '}
                      <Text style={{ fontWeight: '700', color: c.accent }}>{activeCommunity.invite_code}</Text>
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.leaveBtn, { borderColor: c.border }]}
                    onPress={() => handleLeave(activeCommunity)}
                  >
                    <Text style={[styles.leaveText, { color: c.textSecondary }]}>Leave</Text>
                  </TouchableOpacity>
                </View>

                {activeCommunity.description ? (
                  <Text style={[styles.heroDesc, { color: c.textSecondary }]}>
                    {activeCommunity.description}
                  </Text>
                ) : null}

                <View style={styles.heroBtnRow}>
                  <TouchableOpacity
                    style={[styles.heroActionBtn, { backgroundColor: c.accent }]}
                    onPress={() =>
                      router.push({
                        pathname: '/search-rides',
                        params: { communityId: activeCommunity.id },
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      } as any)
                    }
                  >
                    <Text style={styles.heroActionText}>🔍 Community Rides</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.heroActionBtn, { backgroundColor: c.inputBg, borderColor: c.border, borderWidth: 1 }]}
                    onPress={() =>
                      router.push({
                        pathname: '/post-trip',
                        params: { communityId: activeCommunity.id },
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      } as any)
                    }
                  >
                    <Text style={[styles.heroActionText, { color: c.text }]}>🚗 Publish Ride</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Inner Sub-tabs */}
              <View style={[styles.segmentBar, { backgroundColor: c.surface, borderColor: c.border }]}>
                {([
                  { key: 'feed', label: 'Feed' },
                  { key: 'needs', label: 'Needs' },
                  { key: 'leaderboard', label: 'Top' },
                  { key: 'members', label: 'Peers' },
                ] as Array<{ key: InnerTab; label: string }>).map((tab) => {
                  const active = innerTab === tab.key;
                  return (
                    <TouchableOpacity
                      key={tab.key}
                      style={[styles.segmentBtn, active && { backgroundColor: c.accentMuted }]}
                      onPress={() => setInnerTab(tab.key)}
                    >
                      <Text style={[styles.segmentText, { color: active ? c.accent : c.textSecondary }]}>
                        {tab.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {tabLoading ? (
                <ActivityIndicator color={c.accent} style={{ marginVertical: 24 }} />
              ) : innerTab === 'feed' ? (
                <View style={{ gap: 10 }}>
                  <AppButton label="+ Post Community Update" onPress={() => setShowPostModal(true)} variant="secondary" />
                  {posts.length === 0 ? (
                    <View style={[styles.emptyCard, { backgroundColor: c.surface, borderColor: c.border }]}>
                      <Text style={[styles.emptyText, { color: c.textSecondary }]}>
                        No announcements yet. Share a schedule note or pickup update with members!
                      </Text>
                    </View>
                  ) : (
                    posts.map((p) => (
                      <View
                        key={p.id}
                        style={[styles.postCard, { backgroundColor: c.surface, borderColor: c.border }]}
                      >
                        <View style={styles.postHeader}>
                          <Text style={[styles.postAuthor, { color: c.text }]}>{p.author_name}</Text>
                          {p.is_pinned && (
                            <Text style={[styles.pinBadge, { color: c.accent }]}>📌 Pinned</Text>
                          )}
                        </View>
                        {p.title ? <Text style={[styles.postTitle, { color: c.text }]}>{p.title}</Text> : null}
                        <Text style={[styles.postBody, { color: c.textSecondary }]}>{p.body}</Text>
                        <Text style={[styles.postTime, { color: c.textMuted }]}>
                          {new Date(p.created_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              ) : innerTab === 'needs' ? (
                <View style={{ gap: 10 }}>
                  <AppButton label="🙋 Request a Ride in Group" onPress={() => setShowNeedModal(true)} />
                  {ridesNeeded.length === 0 ? (
                    <View style={[styles.emptyCard, { backgroundColor: c.surface, borderColor: c.border }]}>
                      <Text style={[styles.emptyText, { color: c.textSecondary }]}>
                        No open passenger requests right now. Post when you need a ride so riders can offer a seat!
                      </Text>
                    </View>
                  ) : (
                    ridesNeeded.map((need) => (
                      <View
                        key={need.id}
                        style={[styles.postCard, { backgroundColor: c.surface, borderColor: c.border }]}
                      >
                        <View style={styles.postHeader}>
                          <Text style={[styles.postAuthor, { color: c.text }]}>
                            {need.requester_name} · ⭐ {need.requester_trust}
                          </Text>
                          <Text style={[styles.needSeats, { color: c.accent }]}>
                            💺 {need.seats_needed} seat{need.seats_needed > 1 ? 's' : ''}
                          </Text>
                        </View>
                        <Text style={[styles.needRoute, { color: c.text }]}>
                          🟢 {need.origin_label} → 🔴 {need.dest_label}
                        </Text>
                        <Text style={[styles.postTime, { color: c.textSecondary }]}>
                          🕐 Needs ride at{' '}
                          {new Date(need.depart_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                        {need.notes ? (
                          <Text style={[styles.postBody, { color: c.textSecondary }]}>{need.notes}</Text>
                        ) : null}
                        {need.requester_id !== user?.id && (
                          <TouchableOpacity
                            style={[styles.offerBtn, { backgroundColor: c.accent }]}
                            onPress={() => handleOfferRideForNeed(need)}
                          >
                            <Text style={styles.offerBtnText}>🚗 Offer Ride on This Route</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    ))
                  )}
                </View>
              ) : innerTab === 'leaderboard' ? (
                <View style={{ gap: 8 }}>
                  <Text style={[styles.lbNote, { color: c.textMuted }]}>
                    Verified completed shared trips (updated hourly · anti-gaming protected)
                  </Text>
                  {leaderboard.length === 0 ? (
                    <View style={[styles.emptyCard, { backgroundColor: c.surface, borderColor: c.border }]}>
                      <Text style={[styles.emptyText, { color: c.textSecondary }]}>
                        Complete a shared community trip to claim the #1 spot!
                      </Text>
                    </View>
                  ) : (
                    leaderboard.map((entry, idx) => (
                      <View
                        key={entry.user_id}
                        style={[styles.memberRow, { backgroundColor: c.surface, borderColor: c.border }]}
                      >
                        <Text style={styles.rankText}>
                          {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                        </Text>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.postAuthor, { color: c.text }]}>
                            {entry.name} {entry.is_verified_member ? '✓' : ''}
                          </Text>
                          <Text style={[styles.postTime, { color: c.textSecondary }]}>
                            {entry.shared_rides_count} shared rides · {entry.co2_saved_kg} kg CO₂ saved
                          </Text>
                        </View>
                        <Text style={[styles.trustPill, { color: c.accent }]}>⭐ {entry.trust_score}</Text>
                      </View>
                    ))
                  )}
                </View>
              ) : (
                <View style={{ gap: 8 }}>
                  {members.map((m) => (
                    <View
                      key={m.user_id}
                      style={[styles.memberRow, { backgroundColor: c.surface, borderColor: c.border }]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.postAuthor, { color: c.text }]}>
                          {m.name} {m.is_verified_member ? '✅ Verified Peer' : ''}
                        </Text>
                        <Text style={[styles.postTime, { color: c.textSecondary }]}>
                          {m.role === 'admin' ? 'Organizer · ' : ''}⭐ Trust {m.trust_score}
                        </Text>
                      </View>
                      {!m.is_verified_member && m.user_id !== user?.id && (
                        <TouchableOpacity
                          style={[styles.vouchBtn, { backgroundColor: c.accentMuted, borderColor: c.accent }]}
                          onPress={() => void handleVouch(m.user_id, m.name)}
                        >
                          <Text style={[styles.vouchBtnText, { color: c.accent }]}>Peer Vouch</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ))}
                </View>
              )}
            </>
          ) : (
            /* Open Communities Directory */
            <View style={{ gap: 10 }}>
              <View style={[styles.dirBanner, { backgroundColor: c.accentMuted }]}>
                <Text style={[styles.dirTitle, { color: c.accent }]}>🤝 Join Any Open Community</Text>
                <Text style={[styles.dirSub, { color: c.textSecondary }]}>
                  No college domain email or approval needed. Pick a Pune commuter circle to see shared rides and group alerts.
                </Text>
              </View>

              {communities
                .filter((cm) => cm.status === 'approved')
                .map((cm) => {
                  const cat = CATEGORY_META[cm.category] ?? CATEGORY_META.general!;
                  return (
                    <View
                      key={cm.id}
                      style={[styles.dirCard, { backgroundColor: c.surface, borderColor: c.border }]}
                    >
                      <View style={styles.dirHeader}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.heroTitle, { color: c.text }]}>
                            {cat.icon} {cm.name}
                          </Text>
                          <Text style={[styles.postTime, { color: c.textSecondary }]}>
                            {cm.city} · {cat.label} · {cm.member_count} members
                          </Text>
                        </View>
                        {cm.is_member ? (
                          <TouchableOpacity
                            style={[styles.openBtn, { backgroundColor: c.accentMuted }]}
                            onPress={() => {
                              setSelectedId(cm.id);
                              setBrowsingAll(false);
                            }}
                          >
                            <Text style={[styles.openBtnText, { color: c.accent }]}>Open</Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            style={[styles.openBtn, { backgroundColor: c.accent }]}
                            onPress={() => void handleJoin(cm)}
                            disabled={submitting}
                          >
                            <Text style={[styles.openBtnText, { color: '#fff' }]}>Join</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      {cm.description ? (
                        <Text style={[styles.postBody, { color: c.textSecondary }]}>{cm.description}</Text>
                      ) : null}
                    </View>
                  );
                })}
            </View>
          )}
        </ScrollView>
      )}

      {/* Join by Invite Code Modal */}
      <Modal visible={showCodeModal} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>Join with Invite Code</Text>
            <Text style={[styles.modalSub, { color: c.textSecondary }]}>
              Got a 6-character code from a friend? Enter it below (e.g. ZEAL2025 or HINJEW).
            </Text>
            <TextInput
              style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="Invite code"
              placeholderTextColor={c.textMuted}
              autoCapitalize="characters"
              value={inviteCodeInput}
              onChangeText={setInviteCodeInput}
            />
            <View style={styles.modalActions}>
              <AppButton label="Cancel" variant="secondary" onPress={() => setShowCodeModal(false)} style={{ flex: 1 }} />
              <AppButton label="Join" onPress={() => void handleJoinByCode()} loading={submitting} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Request New Community Modal */}
      <Modal visible={showRequestModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>Request New Community</Text>
            <TextInput
              style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="Community name (e.g. COEP & Shivajinagar)"
              placeholderTextColor={c.textMuted}
              value={reqName}
              onChangeText={setReqName}
            />
            <View style={styles.catRow}>
              {(['college', 'workplace', 'neighborhood', 'general'] as const).map((catKey) => (
                <TouchableOpacity
                  key={catKey}
                  style={[
                    styles.catChip,
                    {
                      backgroundColor: reqCategory === catKey ? c.accent : c.inputBg,
                      borderColor: reqCategory === catKey ? c.accent : c.border,
                    },
                  ]}
                  onPress={() => setReqCategory(catKey)}
                >
                  <Text style={{ color: reqCategory === catKey ? '#fff' : c.textSecondary, fontSize: 12, fontWeight: '600' }}>
                    {CATEGORY_META[catKey]?.icon} {CATEGORY_META[catKey]?.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="City"
              placeholderTextColor={c.textMuted}
              value={reqCity}
              onChangeText={setReqCity}
            />
            <TextInput
              style={[styles.input, styles.textArea, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="Short description (optional)"
              placeholderTextColor={c.textMuted}
              multiline
              value={reqDesc}
              onChangeText={setReqDesc}
            />
            <View style={styles.modalActions}>
              <AppButton label="Cancel" variant="secondary" onPress={() => setShowRequestModal(false)} style={{ flex: 1 }} />
              <AppButton label="Submit" onPress={() => void handleRequestCommunity()} loading={submitting} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Post Feed Update Modal */}
      <Modal visible={showPostModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
            <Text style={[styles.modalTitle, { color: c.text }]}>Post Community Update</Text>
            <TextInput
              style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="Title (optional)"
              placeholderTextColor={c.textMuted}
              value={postTitle}
              onChangeText={setPostTitle}
            />
            <TextInput
              style={[styles.input, styles.textArea, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
              placeholder="Share schedule notes, metro feeder updates, or exam commute info..."
              placeholderTextColor={c.textMuted}
              multiline
              value={postBody}
              onChangeText={setPostBody}
            />
            <View style={styles.modalActions}>
              <AppButton label="Cancel" variant="secondary" onPress={() => setShowPostModal(false)} style={{ flex: 1 }} />
              <AppButton label="Post" onPress={() => void handleCreatePost()} loading={submitting} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Post Ride Needed Modal */}
      <Modal visible={showNeedModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
            <View style={[styles.modalCard, { backgroundColor: c.surface }]}>
              <Text style={[styles.modalTitle, { color: c.text }]}>Ask Group for a Ride</Text>
              <View style={{ zIndex: 30, gap: 8 }}>
                <PlaceSearch label="Pickup point" value={needOrigin?.label ?? ''} onSelect={setNeedOrigin} dotColor="🟢" />
                <PlaceSearch label="Destination" value={needDest?.label ?? ''} onSelect={setNeedDest} dotColor="🔴" />
              </View>
              <View style={styles.rowBetween}>
                <Text style={[styles.postAuthor, { color: c.text }]}>Depart in:</Text>
                <View style={styles.catRow}>
                  {[1, 2, 4, 12].map((hrs) => (
                    <TouchableOpacity
                      key={hrs}
                      style={[
                        styles.catChip,
                        {
                          backgroundColor: needHoursAhead === hrs ? c.accent : c.inputBg,
                          borderColor: needHoursAhead === hrs ? c.accent : c.border,
                        },
                      ]}
                      onPress={() => setNeedHoursAhead(hrs)}
                    >
                      <Text style={{ color: needHoursAhead === hrs ? '#fff' : c.textSecondary, fontSize: 12, fontWeight: '600' }}>
                        +{hrs}h
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              <View style={styles.rowBetween}>
                <Text style={[styles.postAuthor, { color: c.text }]}>Seats needed: {needSeats}</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity onPress={() => setNeedSeats((s) => Math.max(1, s - 1))} style={[styles.stepBtn, { borderColor: c.border }]}>
                    <Text style={{ color: c.text, fontWeight: '700' }}>−</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setNeedSeats((s) => Math.min(4, s + 1))} style={[styles.stepBtn, { borderColor: c.border }]}>
                    <Text style={{ color: c.text, fontWeight: '700' }}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <TextInput
                style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.inputBg }]}
                placeholder="Notes (optional, e.g. outside main gate)"
                placeholderTextColor={c.textMuted}
                value={needNotes}
                onChangeText={setNeedNotes}
              />
              <View style={styles.modalActions}>
                <AppButton label="Cancel" variant="secondary" onPress={() => setShowNeedModal(false)} style={{ flex: 1 }} />
                <AppButton label="Post Request" onPress={() => void handleCreateNeed()} loading={submitting} style={{ flex: 1 }} />
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  topTitleWrap: { flex: 1, minWidth: 0 },
  pageTitle: { fontSize: 20, fontWeight: '800' },
  pageSub: { fontSize: 12, marginTop: 2 },
  topActions: { flexDirection: 'row', gap: 6, flexShrink: 0 },
  iconChip: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  iconChipText: { fontSize: 12, fontWeight: '700' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 16, gap: 12, paddingBottom: 36 },

  pendingCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  pendingTitle: { fontSize: 14, fontWeight: '700', color: '#92400E' },
  pendingSub: { fontSize: 12, color: '#B45309' },
  poolShortcutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 13,
  },

  switcherRow: { gap: 8, paddingBottom: 2 },
  commPill: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  commPillText: { fontSize: 13, fontWeight: '700' },

  heroCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  heroTitle: { fontSize: 17, fontWeight: '800' },
  heroMeta: { fontSize: 12, marginTop: 3 },
  heroDesc: { fontSize: 13, lineHeight: 19 },
  leaveBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  leaveText: { fontSize: 12, fontWeight: '600' },
  heroBtnRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  heroActionBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  heroActionText: { color: '#fff', fontSize: 13, fontWeight: '700' },

  segmentBar: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  segmentText: { fontSize: 13, fontWeight: '700' },

  emptyCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 18,
    alignItems: 'center',
  },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },

  postCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 13,
    gap: 6,
  },
  postHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  postAuthor: { fontSize: 14, fontWeight: '700' },
  pinBadge: { fontSize: 11, fontWeight: '700' },
  postTitle: { fontSize: 15, fontWeight: '700' },
  postBody: { fontSize: 13, lineHeight: 19 },
  postTime: { fontSize: 11 },

  needSeats: { fontSize: 12, fontWeight: '700' },
  needRoute: { fontSize: 14, fontWeight: '700' },
  offerBtn: {
    marginTop: 6,
    borderRadius: 9,
    paddingVertical: 9,
    alignItems: 'center',
  },
  offerBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },

  lbNote: { fontSize: 11, textAlign: 'center', marginBottom: 2 },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  rankText: { fontSize: 18, fontWeight: '800', width: 32, textAlign: 'center' },
  trustPill: { fontSize: 13, fontWeight: '700' },
  vouchBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  vouchBtnText: { fontSize: 12, fontWeight: '700' },

  dirBanner: { borderRadius: 12, padding: 14, gap: 4 },
  dirTitle: { fontSize: 15, fontWeight: '800' },
  dirSub: { fontSize: 12, lineHeight: 18 },
  dirCard: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  dirHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  openBtn: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  openBtnText: { fontSize: 13, fontWeight: '700' },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: '800' },
  modalSub: { fontSize: 13, lineHeight: 19 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  textArea: { minHeight: 80, textAlignVertical: 'top' },
  catRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  catChip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
