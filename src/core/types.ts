export type Lang = 'ar' | 'en'
export type Role = 'visitor' | 'parent' | 'teacher' | 'coordinator' | 'manager'
export type Activity = 'online'|'onsite'|'football'|'camp'|'course'|'nursery'
export type RouteName =
  'home'|'programs'|'program'|'register'|'registered'|'login'|'activate'|'privacy'|'refund'|'contact'|'about'|'help'|'search'|
  'today'|'schedule'|'lesson'|'excuse'|'change'|'plan'|'reports'|'report'|'family'|'profile'|'link'|'email'|
  'learning'|'notices'|'subscriptions'|'request'|'attendance'|'roster'|'evaluate'|'work'|'requests'|'enrollments'|'oversight'|'staff'|'settings'|'createSession'|'student'|'staffReport'|
  'payments'|'payroll'|'finance'|'messages'|'library'|'faculty'|'availability'|'quality'|'tools'|'rules'|'archive'
export interface Route { name:RouteName; id?:string; sub?:string; activity?:Activity; role?:Role; game?:import('../learning/types').Game }
export type T = (ar:string,en:string)=>string
export type OnlineHold = {studentId:string; lessonId:string; pending:boolean}
export type Actor = {billingView?:import('../billing/projection').BillingView; bookingView?:import('../requests/reservations').BookingView; onlineHolds?:OnlineHold[]; role: Role; id: string; name:string; studentIds:string[]; branchScope?:string}
export type Person = {id:string; name:string; nameEn:string; role:'teacher'|'coordinator'|'manager'; active:boolean}
export type Passage = {surah:number; from:number; to:number}
export type Student = {
  id:string; name:string; nameEn:string; code:string; email:string; avatar?:string;
  teacherId:string; activity:Activity; branch:string; level:string; phone?:string; age?:number
}
export type Lesson = {
  season?:'ramadan'|'fitr'|'adha';
  id:string; studentIds:string[]; teacherId:string; activity:Activity; title:string; titleEn:string;
  date:string; time:string; duration:number; status:'scheduled'|'complete'|'cancelled';
  meetingUrl?:string; browserUrl?:string; meetingId?:string; location?:string; note?:string
}
export type Attendance = 'present'|'late'|'absent'|'excused'
export type FootballScores = {skill:number; fitness:number; teamwork:number; conduct:number}
export type QuranScores = Partial<Record<'memorization'|'revision'|'tajweed'|'commitment'|'manners', number>>
export type LessonWork = {memorized?:string; revised?:string; curriculum?:string}
export type Evaluation = {
  // Detailed reports use quran. The four original fields stay zero in that format.
  quran?:QuranScores; work?:LessonWork; schoolPercent?:number;
  football?:Partial<FootballScores>;
  marks?:{surah:number;ayah:number;word?:number;status:'practice'|'mastered'}[];
  id:string; lessonId:string; studentId:string; teacherId:string; attendance:Attendance; 
  memorization:number; revision:number; tajweed:number; behavior:number; notes:string;
  assignment?:Passage; review?:Passage; createdAt:string; published:boolean
}
export type PlanItem = {
  id:string; studentId:string; date:string; kind:'memorize'|'revise'|'listen'; passage:Passage; done:boolean; note?:string
}
export type RequestType = 'reactivate'|'excuse'|'change'|'makeup'|'link'|'email'|'support'|'renew'|'pause'|'withdraw'
export type Ticket = {
  booking?:import('../requests/reservations').Booking
  /** Actual lesson IDs recorded by the scheduling transaction, never supplied on a decision. */
  appliedLessonIds?:string[]
  officeContact?:'phone'|'message'|'inPerson';
  receiptRequested?:true;
  batchId?:string; requestedWeeks?:number;
  scheduleReason?:'ramadan'|'school'|'holiday'|'prayer'|'other';
  changeType?:'temporary'|'permanent'|'duration'|'extra'; duration?:number; starts?:string;
  preStart?:true; withdrawalQuote?:import('../requests/withdrawal').WithdrawalQuote;
  stopTerm?:Pick<Subscription,'id'|'activity'|'start'|'end'>;
  requestedEmail?:string; siblingCode?:string; linkedStudentId?:string;
  id:string; kind:RequestType; studentId:string; lessonId?:string; message:string;
  requestedDate?:string; requestedTime?:string; status:'pending'|'approved'|'rejected'|'cancelled';
  createdAt:string; handledAt?:string; handledBy?:string; response?:string; submittedBy:string
}
export type Registration = {
 id:string; activity:Activity; name:string; age:number; phone:string; email:string; guardian:string;
 branch:string; level:string; notes:string; preferredDays:string[]; preferredTime:string; createdAt:string;
 status:'pending'|'contacted'|'accepted'|'declined'; assignedTeacher?:string; acceptedStudentId?:string; response?:string; extra?:Record<string,string>
}
export type TermMessage = Pick<Subscription,'activity'|'start'|'end'> & {termId:string; month:string; issuedAt:string}
export type Notice={termMessage?:TermMessage; id:string; studentId:string; title:string; titleEn?:string; body:string; bodyEn?:string; date:string; read:boolean; route?:Route}
export type WorkEntry = {id:string;staffId:string; date:string; title:string; body:string; completed:boolean; createdAt:string}
export type ProgressEntry = {id:string;studentId:string;type:'read'|'quiz'|'review';label:string;score?:number;createdAt:string}
export type Subscription={id:string;studentId:string;activity:Activity;start:string;end:string;sessions:number;status:'active'|'paused'|'expired'}
export type FeatureKind = 'balance'|'groupApplicant'|'zoomClarification'|'workMinutes'|'teacherRequirement'|'teacherReview'|'postponement'|'tuition'|'bookingFees'|'payRate'|'payWallet'|'expenseTemplate'|'ownerSnapshot'|'usdQuote'|'studentTransfer'|'transferSplit'|'splitReview'|'teacherCoordinator'|
  'receipt'|'expense'|'salary'|'budget'|'paymentMethod'|'message'|'ack'|'template'|'resource'|'trainingPhoto'|'shared'|'completion'|'faculty'|'slot'|'quality'|'points'|'rating'|'reminder'|'monthly'|'nomination'|'archive'
export type Entry = {id:string;kind:FeatureKind;authorId:string;studentId?:string;staffId?:string;recipientId?:string;createdAt:string;updatedAt?:string;fields:Record<string,string>}
/** Read-only totals on a guardian's snapshot. Receipt evidence stays with its author and the office. */
export type SharedTuition = {
 studentId:string; month:string; currency:import('../finance/money').Currency; status:'approved'|'pending'; amount:string
}
export type Academy = {
 sharedTuition?:SharedTuition[]
 entries:Entry[];
 revision:number; students:Student[]; people:Person[]; lessons:Lesson[]; evaluations:Evaluation[];
 plan:PlanItem[]; tickets:Ticket[]; registrations:Registration[]; notices:Notice[]; work:WorkEntry[];
 progress:ProgressEntry[]; subscriptions:Subscription[]
}
export type Collection = Exclude<keyof Academy,'revision'|'sharedTuition'>
export type Mutation = { [K in Collection]: {collection:K; record:Academy[K][number]} }[Collection]
export type Save = (changes:Mutation[], libraryAttachment?:string)=>Promise<boolean>
export interface ScreenProps {
 openings?:import('../catalog/openingsClient').OpeningsRequest
 insights?:import('../insights/client').InsightsRequest
 push?:import('../push/client').PushRequest
 guardian?:import('../guardians/client').GuardianRequest
 integration?:import('../integrations/client').IntegrationRequest
 accounts?:import('../onboarding/client').AccountsRequest
 readLibraryFile?:(entryId:string,fileKey:string)=>Promise<string|undefined>;
 lang:Lang; t:T; route:Route; go:(name:RouteName, params?:Omit<Route,'name'>)=>void; back:()=>void;
 data:Academy; actor:Actor; student:Student|undefined; save:Save; busy:boolean; demo:boolean;
 selectStudent:(id:string)=>void; toast:(message:string)=>void
}
