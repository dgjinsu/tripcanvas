package com.tripcanvas.api.invite;

import com.tripcanvas.api.invite.InviteDtos.InviteResponse;
import com.tripcanvas.api.invite.InviteDtos.JoinRequest;
import com.tripcanvas.api.invite.InviteDtos.JoinResponse;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 초대 링크로 들어오는 사람의 API. 로그인과 CSRF 없이 부른다. 호출 수는 주소마다 센다(결정 0045). */
@RestController
@RequestMapping("/api/invites/{code}")
@RateLimited(RateLimitGroup.INVITE)
class InviteController {

    private final InviteService service;

    InviteController(InviteService service) {
        this.service = service;
    }

    @GetMapping
    InviteResponse view(@PathVariable String code) {
        return service.view(code);
    }

    @PostMapping("/join")
    JoinResponse join(@PathVariable String code, @RequestBody JoinRequest request) {
        return service.join(code, request);
    }
}
