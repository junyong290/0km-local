CREATE TABLE IF NOT EXISTS member (
 id CHAR(36) PRIMARY KEY, email VARCHAR(254) NOT NULL UNIQUE, password_hash VARCHAR(100) NOT NULL,
 nickname VARCHAR(50) NOT NULL UNIQUE, bio VARCHAR(280) NOT NULL DEFAULT '', avatar VARCHAR(30) NOT NULL DEFAULT 'sand', share_state BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS kakao_identity (
 provider_id VARCHAR(32) PRIMARY KEY,user_id CHAR(36) NOT NULL UNIQUE,
 linked_ms BIGINT NOT NULL,terms_version VARCHAR(24),FOREIGN KEY(user_id) REFERENCES member(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS device_login (
 id CHAR(36) PRIMARY KEY,user_id CHAR(36) NOT NULL,token_hash CHAR(64) NOT NULL UNIQUE,
 audience VARCHAR(255) NOT NULL,expires_ms BIGINT NOT NULL,INDEX(expires_ms),
 FOREIGN KEY(user_id) REFERENCES member(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS city(id CHAR(36) PRIMARY KEY, slug VARCHAR(30) NOT NULL UNIQUE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS atlas_outfit(user_id CHAR(36) PRIMARY KEY, outfit TEXT NOT NULL, presets TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES member(id) ON DELETE CASCADE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS atlas_owned(user_id CHAR(36) NOT NULL,item VARCHAR(32) NOT NULL,cost INT NOT NULL,PRIMARY KEY(user_id,item),FOREIGN KEY(user_id) REFERENCES member(id) ON DELETE CASCADE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS source_record(id CHAR(36) PRIMARY KEY, provider VARCHAR(100) NOT NULL, dataset_id VARCHAR(120) NOT NULL, source_key VARCHAR(160) NOT NULL, source_url VARCHAR(2000) NOT NULL, retrieved_at VARCHAR(60) NOT NULL, raw_sha256 CHAR(64) NOT NULL, license VARCHAR(1000) NOT NULL, UNIQUE(provider,dataset_id,source_key)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS landmark(id CHAR(36) PRIMARY KEY, slug VARCHAR(90) NOT NULL UNIQUE, city_id CHAR(36) NOT NULL, source_record_id CHAR(36) NOT NULL UNIQUE,name VARCHAR(150) NOT NULL,latitude DECIMAL(10,7) NOT NULL,longitude DECIMAL(10,7) NOT NULL, FOREIGN KEY(city_id) REFERENCES city(id),FOREIGN KEY(source_record_id) REFERENCES source_record(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS study_space(id CHAR(36) PRIMARY KEY, slug VARCHAR(90) NOT NULL UNIQUE, name VARCHAR(100) NOT NULL,city_id CHAR(36) NOT NULL, primary_landmark_id CHAR(36), FOREIGN KEY(city_id) REFERENCES city(id), FOREIGN KEY(primary_landmark_id) REFERENCES landmark(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS room(id CHAR(36) PRIMARY KEY, space_id CHAR(36) NOT NULL UNIQUE,version BIGINT NOT NULL DEFAULT 1, FOREIGN KEY(space_id) REFERENCES study_space(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS membership(id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL UNIQUE, room_id CHAR(36) NOT NULL,tab_id VARCHAR(80) NOT NULL, controller_version BIGINT NOT NULL DEFAULT 1, version BIGINT NOT NULL DEFAULT 1,seat_id VARCHAR(12), expires_at TIMESTAMP(3) NULL, UNIQUE(room_id,seat_id),FOREIGN KEY(user_id) REFERENCES member(id),FOREIGN KEY(room_id) REFERENCES room(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS visit(user_id CHAR(36) NOT NULL,space_id CHAR(36) NOT NULL, PRIMARY KEY(user_id,space_id),FOREIGN KEY(user_id) REFERENCES member(id),FOREIGN KEY(space_id) REFERENCES study_space(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS room_chat(id BIGINT PRIMARY KEY AUTO_INCREMENT, room_id CHAR(36) NOT NULL,user_id CHAR(36) NOT NULL, body VARCHAR(500) NOT NULL,created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),INDEX(room_id,id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS focus_session(id CHAR(36) PRIMARY KEY,user_id CHAR(36) NOT NULL,state VARCHAR(12) NOT NULL,zone VARCHAR(80) NOT NULL,started_ms BIGINT NOT NULL,ended_ms BIGINT,target_minutes INT NOT NULL,version BIGINT NOT NULL DEFAULT 1,active_user CHAR(36) GENERATED ALWAYS AS (CASE WHEN state <> 'ENDED' THEN user_id ELSE NULL END) STORED UNIQUE,FOREIGN KEY(user_id) REFERENCES member(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS focus_interval(id CHAR(36) PRIMARY KEY,session_id CHAR(36) NOT NULL, start_ms BIGINT NOT NULL,end_ms BIGINT,FOREIGN KEY(session_id) REFERENCES focus_session(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS command_result(user_id CHAR(36) NOT NULL,op VARCHAR(140) NOT NULL,cmd_key VARCHAR(128) NOT NULL,payload_hash CHAR(64) NOT NULL,result_json MEDIUMTEXT NOT NULL,PRIMARY KEY(user_id,op,cmd_key)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS follow_edge(follower CHAR(36) NOT NULL,following CHAR(36) NOT NULL,PRIMARY KEY(follower,following),FOREIGN KEY(follower) REFERENCES member(id),FOREIGN KEY(following) REFERENCES member(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS post(id CHAR(36) PRIMARY KEY,user_id CHAR(36) NOT NULL, category VARCHAR(30) NOT NULL,title VARCHAR(160) NOT NULL,body TEXT NOT NULL,created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),FOREIGN KEY(user_id) REFERENCES member(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS comment_entry(id CHAR(36) PRIMARY KEY,post_id CHAR(36) NOT NULL,user_id CHAR(36) NOT NULL,body TEXT NOT NULL,created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),FOREIGN KEY(post_id) REFERENCES post(id) ON DELETE CASCADE,FOREIGN KEY(user_id) REFERENCES member(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS review(id CHAR(36) PRIMARY KEY,space_id CHAR(36) NOT NULL,user_id CHAR(36) NOT NULL,rating INT NOT NULL,body TEXT NOT NULL,created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),UNIQUE(space_id,user_id),FOREIGN KEY(space_id) REFERENCES study_space(id),FOREIGN KEY(user_id) REFERENCES member(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS favorite(user_id CHAR(36) NOT NULL,target_type VARCHAR(16) NOT NULL,target_id CHAR(36) NOT NULL,PRIMARY KEY(user_id,target_type,target_id),FOREIGN KEY(user_id) REFERENCES member(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS study_plan(id CHAR(36) PRIMARY KEY,user_id CHAR(36) NOT NULL,title VARCHAR(160) NOT NULL,goal_minutes INT NOT NULL,FOREIGN KEY(user_id) REFERENCES member(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS plan_item(id CHAR(36) PRIMARY KEY,plan_id CHAR(36) NOT NULL,title VARCHAR(160) NOT NULL,done BOOLEAN NOT NULL DEFAULT FALSE,FOREIGN KEY(plan_id) REFERENCES study_plan(id) ON DELETE CASCADE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS destination(id CHAR(36) PRIMARY KEY,airport CHAR(3) NOT NULL UNIQUE,city_id CHAR(36) NOT NULL,name VARCHAR(100) NOT NULL,FOREIGN KEY(city_id) REFERENCES city(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS route(id CHAR(36) PRIMARY KEY,destination_id CHAR(36) NOT NULL,origin CHAR(3) NOT NULL,flight_number VARCHAR(16) NOT NULL,minutes INT NOT NULL,source_url VARCHAR(2000) NOT NULL,valid_from DATE NOT NULL,valid_until DATE NOT NULL,version CHAR(64) NOT NULL,FOREIGN KEY(destination_id) REFERENCES destination(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS trip_draft(id CHAR(36) PRIMARY KEY,user_id CHAR(36) NOT NULL,route_id CHAR(36) NOT NULL,route_version CHAR(64) NOT NULL,version BIGINT NOT NULL DEFAULT 1,seat_id CHAR(3),layout_version VARCHAR(60),ticket_id CHAR(36),expires_ms BIGINT NOT NULL,consumed BOOLEAN NOT NULL DEFAULT FALSE,FOREIGN KEY(user_id) REFERENCES member(id),FOREIGN KEY(route_id) REFERENCES route(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS journey(id CHAR(36) PRIMARY KEY,draft_id CHAR(36) NOT NULL UNIQUE,user_id CHAR(36) NOT NULL,focus_id CHAR(36) NOT NULL,start_ms BIGINT NOT NULL,end_ms BIGINT NOT NULL,state VARCHAR(12) NOT NULL,version BIGINT NOT NULL DEFAULT 1,active_user CHAR(36) GENERATED ALWAYS AS (CASE WHEN state='ACTIVE' THEN user_id ELSE NULL END) STORED UNIQUE,FOREIGN KEY(draft_id) REFERENCES trip_draft(id),FOREIGN KEY(focus_id) REFERENCES focus_session(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS import_run(id CHAR(36) PRIMARY KEY,created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),status VARCHAR(20) NOT NULL,record_count INT NOT NULL,sha256 CHAR(64) NOT NULL,staged_json MEDIUMTEXT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS source_provenance(source_record_id CHAR(36) PRIMARY KEY,metadata JSON NOT NULL,FOREIGN KEY(source_record_id) REFERENCES source_record(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hidden_content(content_id CHAR(36) PRIMARY KEY) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS route_evidence(route_id CHAR(36) PRIMARY KEY,representative_seconds INT NOT NULL,metadata JSON NOT NULL,FOREIGN KEY(route_id) REFERENCES route(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS route_revision(route_id CHAR(36) NOT NULL, revision CHAR(64) NOT NULL, metadata JSON NOT NULL, PRIMARY KEY(route_id,revision), FOREIGN KEY(route_id) REFERENCES route(id)) ENGINE=InnoDB;
INSERT IGNORE INTO route_revision(route_id,revision,metadata) SELECT r.id,r.version,e.metadata FROM route r INNER JOIN route_evidence e ON e.route_id=r.id;
CREATE TABLE IF NOT EXISTS journey_route_snapshot(journey_id CHAR(36) PRIMARY KEY, metadata JSON NOT NULL, FOREIGN KEY(journey_id) REFERENCES journey(id)) ENGINE=InnoDB;

-- A shared itinerary has its own clock. Each passenger who is present gets
-- an ordinary private journey and focus session linked below.
CREATE TABLE IF NOT EXISTS study_flight(
 id CHAR(36) PRIMARY KEY, host_id CHAR(36) NOT NULL, name VARCHAR(60) NOT NULL,
 capacity INT NOT NULL, zone VARCHAR(80) NOT NULL, departure BIGINT NOT NULL, arrival BIGINT NOT NULL,
 revision BIGINT NOT NULL DEFAULT 1, phase VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED',
 snapshot JSON NOT NULL, INDEX(phase,departure), INDEX(phase,arrival), FOREIGN KEY(host_id) REFERENCES member(id)
) ENGINE=InnoDB;
-- A revocable capability is independent of the durable booking ID and the
-- public image key. Upgrade pre-existing bookings without replacing their IDs.
CREATE TABLE IF NOT EXISTS study_invite(
 flight_id CHAR(36) PRIMARY KEY, token CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 artwork CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 FOREIGN KEY(flight_id) REFERENCES study_flight(id) ON DELETE CASCADE
) ENGINE=InnoDB;
INSERT INTO study_invite(flight_id,token,artwork)
 SELECT f.id,LOWER(HEX(RANDOM_BYTES(32))),LOWER(HEX(RANDOM_BYTES(16)))
 FROM study_flight f LEFT JOIN study_invite i ON i.flight_id=f.id WHERE i.flight_id IS NULL;
CREATE TABLE IF NOT EXISTS study_passenger(
 flight_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, seen BIGINT NOT NULL,
 seat CHAR(3), layout_version VARCHAR(60), ticket CHAR(36), ready_ms BIGINT, journey_id CHAR(36) UNIQUE, joined_ms BIGINT,
 PRIMARY KEY(flight_id,user_id), UNIQUE(flight_id,seat), INDEX(user_id,flight_id),
 FOREIGN KEY(flight_id) REFERENCES study_flight(id), FOREIGN KEY(user_id) REFERENCES member(id),
 FOREIGN KEY(journey_id) REFERENCES journey(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS study_alarm(
 flight_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, revision BIGINT NOT NULL, kind VARCHAR(16) NOT NULL,
 due BIGINT NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'WAITING', acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
 push_state VARCHAR(24) NOT NULL DEFAULT 'PENDING', kakao_state VARCHAR(24) NOT NULL DEFAULT 'PENDING',
 PRIMARY KEY(flight_id,user_id,revision,kind), INDEX(status,due), INDEX(user_id,status),
 FOREIGN KEY(flight_id) REFERENCES study_flight(id), FOREIGN KEY(user_id) REFERENCES member(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS study_push(
 endpoint_hash CHAR(64) PRIMARY KEY, endpoint VARCHAR(2048) NOT NULL,
 user_id CHAR(36) NOT NULL, FOREIGN KEY(user_id) REFERENCES member(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ticket_issuance(ticket_id CHAR(36) PRIMARY KEY, issued_ms BIGINT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS route_revision(route_id CHAR(36) NOT NULL, revision CHAR(64) NOT NULL, metadata JSON NOT NULL, PRIMARY KEY(route_id,revision), FOREIGN KEY(route_id) REFERENCES route(id)) ENGINE=InnoDB;
INSERT IGNORE INTO route_revision(route_id,revision,metadata) SELECT r.id,r.version,e.metadata FROM route r INNER JOIN route_evidence e ON e.route_id=r.id;
CREATE TABLE IF NOT EXISTS journey_route_snapshot(journey_id CHAR(36) PRIMARY KEY, metadata JSON NOT NULL, FOREIGN KEY(journey_id) REFERENCES journey(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ticket_issuance(ticket_id CHAR(36) PRIMARY KEY, issued_ms BIGINT NOT NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS focus_context(session_id CHAR(36) PRIMARY KEY,plan_id CHAR(36),goal_reached_ms BIGINT,end_reason VARCHAR(30),FOREIGN KEY(session_id) REFERENCES focus_session(id),FOREIGN KEY(plan_id) REFERENCES study_plan(id) ON DELETE SET NULL) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS chat_command(user_id CHAR(36) NOT NULL,room_id CHAR(36) NOT NULL,client_id VARCHAR(80) NOT NULL,chat_id BIGINT NOT NULL UNIQUE,PRIMARY KEY(user_id,room_id,client_id),FOREIGN KEY(chat_id) REFERENCES room_chat(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS profile_preferences(user_id CHAR(36) PRIMARY KEY,share_follows BOOLEAN NOT NULL DEFAULT TRUE,FOREIGN KEY(user_id) REFERENCES member(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS plan_details(plan_id CHAR(36) PRIMARY KEY,plan_date DATE,description VARCHAR(1000) NOT NULL DEFAULT '',FOREIGN KEY(plan_id) REFERENCES study_plan(id) ON DELETE CASCADE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS item_order(item_id CHAR(36) PRIMARY KEY,sort_order INT NOT NULL,FOREIGN KEY(item_id) REFERENCES plan_item(id) ON DELETE CASCADE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS source_revision(source_record_id CHAR(36) NOT NULL,sha256 CHAR(64) NOT NULL,retrieved_at VARCHAR(60) NOT NULL,metadata JSON NOT NULL,PRIMARY KEY(source_record_id,sha256),FOREIGN KEY(source_record_id) REFERENCES source_record(id)) ENGINE=InnoDB;
INSERT IGNORE INTO source_revision(source_record_id,sha256,retrieved_at,metadata) SELECT s.id,s.raw_sha256,s.retrieved_at,p.metadata FROM source_record s JOIN source_provenance p ON p.source_record_id=s.id;
CREATE TABLE IF NOT EXISTS space_anchor_override(space_id CHAR(36) PRIMARY KEY,landmark_id CHAR(36) NOT NULL,actor_id CHAR(36) NOT NULL,changed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),FOREIGN KEY(space_id) REFERENCES study_space(id),FOREIGN KEY(landmark_id) REFERENCES landmark(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS ticket_focus(bound_ticket_id CHAR(36) PRIMARY KEY, bound_mode VARCHAR(24) NOT NULL,bound_focus_id CHAR(36),bound_state VARCHAR(12),FOREIGN KEY(bound_focus_id) REFERENCES focus_session(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS draft_settings(settings_draft_id CHAR(36) PRIMARY KEY,planned_target INT NOT NULL,planned_break INT NOT NULL,preferred_space CHAR(36),start_zone VARCHAR(80),preview_seat CHAR(3),FOREIGN KEY(settings_draft_id) REFERENCES trip_draft(id),FOREIGN KEY(preferred_space) REFERENCES study_space(id)) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS hidden_review(review_id CHAR(36) PRIMARY KEY,FOREIGN KEY(review_id) REFERENCES review(id) ON DELETE CASCADE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS review_moderation(sequence_id BIGINT PRIMARY KEY AUTO_INCREMENT,review_id CHAR(36) NOT NULL,actor_id CHAR(36) NOT NULL,visible BOOLEAN NOT NULL,reason VARCHAR(500) NOT NULL,created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),INDEX(review_id,sequence_id),FOREIGN KEY(actor_id) REFERENCES member(id)) ENGINE=InnoDB;
INSERT IGNORE INTO ticket_focus(bound_ticket_id,bound_mode,bound_focus_id,bound_state) SELECT d.ticket_id,CASE WHEN f.id IS NULL THEN 'START_NEW' ELSE 'CONTINUE_CURRENT' END,f.id,f.state FROM trip_draft d LEFT JOIN focus_session f ON f.active_user=d.user_id WHERE d.ticket_id IS NOT NULL AND d.consumed=FALSE;

CREATE TABLE IF NOT EXISTS account_recovery (
  member_id CHAR(36) PRIMARY KEY, code_digest CHAR(64) NOT NULL UNIQUE,
  FOREIGN KEY(member_id) REFERENCES member(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Immutable, owner-scoped result. Releasing the live reservation never erases the ticket.
CREATE TABLE IF NOT EXISTS journey_exit(
 journey_id CHAR(36) PRIMARY KEY, user_id CHAR(36) NOT NULL, flight_id CHAR(36),
 seat CHAR(3) NOT NULL, left_ms BIGINT NOT NULL, focused_ms BIGINT NOT NULL, outfit JSON,
 UNIQUE(flight_id,user_id), FOREIGN KEY(journey_id) REFERENCES journey(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS break_result (
  run_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL,
  game VARCHAR(12) NOT NULL, shared BOOLEAN NOT NULL, points INT NOT NULL, finished_ms BIGINT NOT NULL,
  PRIMARY KEY(run_id,user_id), INDEX by_player(user_id,finished_ms),
  FOREIGN KEY(user_id) REFERENCES member(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS focus_keepsake(
  session_id CHAR(36) PRIMARY KEY,
  space_id CHAR(36),
  outfit TEXT,
  memo VARCHAR(100) CHARACTER SET utf8mb4,
  FOREIGN KEY(session_id) REFERENCES focus_session(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS item_schedule(
  item_id CHAR(36) PRIMARY KEY,
  scheduled_on DATE,
  completed_on DATE,
  completed_ms BIGINT,
  FOREIGN KEY(item_id) REFERENCES plan_item(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS focus_item(
  session_id CHAR(36) NOT NULL, item_id CHAR(36) NOT NULL, linked_ms BIGINT NOT NULL,
  PRIMARY KEY(session_id,item_id),
  FOREIGN KEY(session_id) REFERENCES focus_session(id) ON DELETE CASCADE,
  FOREIGN KEY(item_id) REFERENCES plan_item(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS pending_focus_item(
  user_id CHAR(36) PRIMARY KEY, item_id CHAR(36) NOT NULL,
  FOREIGN KEY(user_id) REFERENCES member(id) ON DELETE CASCADE,
  FOREIGN KEY(item_id) REFERENCES plan_item(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS diary_entry(
  user_id CHAR(36) NOT NULL, entry_day DATE NOT NULL,
  title VARCHAR(160) CHARACTER SET utf8mb4 NOT NULL,
  body MEDIUMTEXT CHARACTER SET utf8mb4 NOT NULL,
  revision BIGINT NOT NULL,
  PRIMARY KEY(user_id, entry_day),
  FOREIGN KEY(user_id) REFERENCES member(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS passport_photo(
  session_id CHAR(36) PRIMARY KEY,
  revision BIGINT NOT NULL,
  kind ENUM('SPACE','HAND') NOT NULL,
  photo_hash CHAR(64) NOT NULL,
  jpeg MEDIUMBLOB NOT NULL,
  FOREIGN KEY(session_id) REFERENCES focus_session(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Admission numbers never replace durable bookings or their link tokens.
CREATE TABLE IF NOT EXISTS study_number (
  flight_id CHAR(36) PRIMARY KEY,
  digits CHAR(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  proof CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  FOREIGN KEY(flight_id) REFERENCES study_flight(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS study_controller (
  user_id CHAR(36) PRIMARY KEY,
  device CHAR(64) NOT NULL,
  generation BIGINT NOT NULL DEFAULT 1,
  gate CHAR(36), seen BIGINT NOT NULL,
  background BOOLEAN NOT NULL DEFAULT FALSE,
  FOREIGN KEY(user_id) REFERENCES member(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- A preview is advisory. Only study_passenger's unique seat is a ticket.
CREATE TABLE IF NOT EXISTS study_preview(
 flight_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, stage VARCHAR(12) NOT NULL,
 candidate CHAR(3), updated_ms BIGINT NOT NULL, PRIMARY KEY(flight_id,user_id),
 FOREIGN KEY(flight_id,user_id) REFERENCES study_passenger(flight_id,user_id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS study_launch(
 flight_id CHAR(36) PRIMARY KEY, booked_ms BIGINT NOT NULL, requested_ms BIGINT NOT NULL,
 FOREIGN KEY(flight_id) REFERENCES study_flight(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Optional community data. No pre-existing reservation is listed implicitly.
CREATE TABLE IF NOT EXISTS community_listing (
 id CHAR(36) PRIMARY KEY, owner_id CHAR(36) NOT NULL, flight_id CHAR(36) UNIQUE, room_id CHAR(36),
 title VARCHAR(80) NOT NULL, intro VARCHAR(300) NOT NULL, created_ms BIGINT NOT NULL,
 UNIQUE(owner_id,room_id), FOREIGN KEY(owner_id) REFERENCES member(id),
 FOREIGN KEY(flight_id) REFERENCES study_flight(id), FOREIGN KEY(room_id) REFERENCES room(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS post_art (
 post_id CHAR(36) PRIMARY KEY, jpeg MEDIUMBLOB NOT NULL, facts JSON,
 FOREIGN KEY(post_id) REFERENCES post(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS post_heart (
 post_id CHAR(36) NOT NULL, user_id CHAR(36) NOT NULL, created_ms BIGINT NOT NULL,
 PRIMARY KEY(post_id,user_id), FOREIGN KEY(post_id) REFERENCES post(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES member(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS community_flag (
 target_id CHAR(36) NOT NULL, reporter CHAR(36) NOT NULL, reason VARCHAR(300) NOT NULL,
 created_ms BIGINT NOT NULL, PRIMARY KEY(target_id,reporter), FOREIGN KEY(reporter) REFERENCES member(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS atlas_notice (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, recipient CHAR(36) NOT NULL, actor CHAR(36),
 kind VARCHAR(20) NOT NULL, target CHAR(36) NOT NULL, detail VARCHAR(180) NOT NULL,
 event_key VARCHAR(110) NOT NULL, created_ms BIGINT NOT NULL, seen BOOLEAN NOT NULL DEFAULT FALSE,
 UNIQUE(recipient,event_key), INDEX(recipient,id), INDEX(recipient,seen,id),
 FOREIGN KEY(recipient) REFERENCES member(id), FOREIGN KEY(actor) REFERENCES member(id)
) ENGINE=InnoDB;

-- One canonical pair, independent blocks. A request ID prevents stale actions on later requests.
CREATE TABLE IF NOT EXISTS travel_pair (
 lo CHAR(36) NOT NULL, hi CHAR(36) NOT NULL, sender CHAR(36), request_id CHAR(36),
 friends BOOLEAN NOT NULL DEFAULT FALSE, lo_block BOOLEAN NOT NULL DEFAULT FALSE,
 hi_block BOOLEAN NOT NULL DEFAULT FALSE, requested_ms BIGINT NOT NULL DEFAULT 0,
 PRIMARY KEY(lo,hi), INDEX(hi), INDEX(sender,requested_ms), CHECK(lo<hi),
 FOREIGN KEY(lo) REFERENCES member(id), FOREIGN KEY(hi) REFERENCES member(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS travel_presence (
 user_id CHAR(36) PRIMARY KEY, visible BOOLEAN NOT NULL DEFAULT FALSE, last_ms BIGINT NOT NULL,
 FOREIGN KEY(user_id) REFERENCES member(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS travel_offer (
 id CHAR(36) PRIMARY KEY, sender CHAR(36) NOT NULL, recipient CHAR(36) NOT NULL,
 mode VARCHAR(8) NOT NULL, destination CHAR(36) NOT NULL, visit_id CHAR(36),
 state VARCHAR(12) NOT NULL DEFAULT 'PENDING', created_ms BIGINT NOT NULL,
 INDEX(recipient,mode,destination,state), INDEX(sender,created_ms),
 FOREIGN KEY(sender) REFERENCES member(id), FOREIGN KEY(recipient) REFERENCES member(id)
) ENGINE=InnoDB;
