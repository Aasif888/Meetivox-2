import { WebinarEngagementService } from './webinars/webinar-engagement.service';
import { WebinarEngagementController, PublicWebinarEngagementController } from './webinars/webinar-engagement.controller';
import { MeetingScopeInterceptor } from './meetings/meeting-scope.interceptor';
import { WebinarsController, PublicWebinarsController, WebinarEmailWebhookController } from './webinars/webinars.controller';
import { WebinarsService } from './webinars/webinars.service';
import { WebinarEmailService } from './webinars/webinar-email.service';
import { WebinarRoomService } from './webinars/webinar-room.service';
import { Module } from '@nestjs/common';
import { HealthController } from './common/health.controller';
import { APP_GUARD } from '@nestjs/core';
import { ClerkAuthGuard } from './auth/clerk-auth.guard';
import { ClerkTokenService } from './auth/clerk-token.service';
import { MeController } from './auth/me.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { RecordingsController, RecordingWebhookController } from './recordings/recordings.controller';
import { RecordingsService } from './recordings/recordings.service';
import { RecordingDatabase } from './recordings/recording-database.service';
import { B2StorageService } from './recordings/b2-storage.service';
import { LiveKitRecordingService } from './recordings/livekit-recording.service';
import { MeetingsController } from './meetings/meetings.controller';
import { MeetingsService } from './meetings/meetings.service';
import { MeetingAuthService } from './meetings/meeting-auth.service';
import { MeetingRoomService } from './meetings/meeting-room.service';
import { CollaborationController } from './meetings/collaboration.controller';
import { CollaborationService } from './meetings/collaboration.service';
import { TranscriptionController } from './transcription/transcription.controller';
import { TranscriptionService } from './transcription/transcription.service';
import { TranscriptionProvider } from './transcription/transcription-provider';
import { LocalSpeechDetector } from './transcription/local-speech-detector';
import { RecapsService } from './recaps/recaps.service';
import { SummaryProvider } from './recaps/summary-provider';
import { MeetingRecapsController, WebinarRecapsController, PublicSummaryController } from './recaps/recaps.controller';

@Module({
  controllers: [MeetingRecapsController, WebinarRecapsController, PublicSummaryController, WebinarEngagementController, PublicWebinarEngagementController, TranscriptionController, WebinarsController, PublicWebinarsController, WebinarEmailWebhookController, HealthController, MeController, DashboardController, RecordingsController, RecordingWebhookController, MeetingsController, CollaborationController],
  providers: [WebinarEngagementService, MeetingScopeInterceptor, WebinarsService, WebinarEmailService, WebinarRoomService,
    ClerkTokenService,
    RecordingDatabase,
    B2StorageService,
    LiveKitRecordingService,
    RecordingsService,
    MeetingsService,
    MeetingAuthService,
    MeetingRoomService,
    CollaborationService,
    TranscriptionService,
    TranscriptionProvider,
    LocalSpeechDetector,
    RecapsService,
    SummaryProvider,
    { provide: APP_GUARD, useClass: ClerkAuthGuard },
  ],
})
export class AppModule {}
