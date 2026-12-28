import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { RecordingDatabase } from '../recordings/recording-database.service';
import { requireUuid } from '../recordings/recordings.service';
// All present and future ordinary meeting-ID routes use the scoped data lookup
// before parsing commands. Services also use it when invoked by workers.
@Injectable()
export class MeetingScopeInterceptor implements NestInterceptor {
 constructor(private readonly db:RecordingDatabase){}
 async intercept(context:ExecutionContext,next:CallHandler){
  const id=context.switchToHttp().getRequest<{params:{id?:string}}>().params.id;
  if(id){requireUuid(id);await this.db.findMeetingById(id);}
  return next.handle();
 }
}
